
import { blake3 } from "@noble/hashes/blake3";
import { Unzip, UnzipInflate } from "fflate";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const CF = "https://api.cloudflare.com/client/v4";
const encoder = new TextEncoder();

function send(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
}

function hex(bytes) {
  return Array.from(bytes)
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function mime(path) {
  const ext = path.split(".").pop().toLowerCase();

  return ({
    html: "text/html",
    htm: "text/html",
    css: "text/css",
    js: "text/javascript",
    mjs: "text/javascript",
    json: "application/json",
    txt: "text/plain",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    ico: "image/x-icon",
    pdf: "application/pdf",
    woff: "font/woff",
    woff2: "font/woff2",
    mp4: "video/mp4"
  })[ext] || "application/octet-stream";
}

async function cfRequest(path, token, options = {}) {
  const response = await fetch(CF + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.success === false) {
    throw new Error(
      data.errors?.[0]?.message ||
      `Cloudflare API error: ${response.status}`
    );
  }

  return data;
}

function extractZip(bytes) {
  return new Promise((resolve, reject) => {
    const files = {};
    let total = 0;
    let count = 0;
    let failure = null;

    const unzip = new Unzip(file => {
      if (failure || file.name.endsWith("/")) return;

      count++;

      if (count > 1000) {
        failure = "Maximum 1000 files allowed.";
        return;
      }

      const path = file.name.replace(/\\/g, "/");

      if (
        path.startsWith("/") ||
        path.includes("\0") ||
        path.split("/").some(p => p === ".." || p === ".") ||
        /^[a-zA-Z]:/.test(path)
      ) {
        failure = "Unsafe ZIP file path detected.";
        return;
      }

      const chunks = [];
      let fileSize = 0;

      file.ondata = (err, chunk, final) => {
        if (err) {
          failure = "Could not extract ZIP.";
          return;
        }

        fileSize += chunk.length;
        total += chunk.length;

        if (
          fileSize > 10 * 1024 * 1024 ||
          total > 20 * 1024 * 1024
        ) {
          failure = "Extracted files exceed allowed size.";
          file.terminate();
          return;
        }

        chunks.push(chunk);

        if (final) {
          const result = new Uint8Array(fileSize);
          let offset = 0;

          for (const part of chunks) {
            result.set(part, offset);
            offset += part.length;
          }

          files[path] = result;
        }
      };

      file.start();
    });

    unzip.register(UnzipInflate);

    try {
      unzip.push(bytes, true);

      if (failure) {
        reject(new Error(failure));
        return;
      }

      if (!Object.keys(files).length) {
        reject(new Error("ZIP file is empty."));
        return;
      }

      resolve(files);
    } catch {
      reject(new Error("Invalid or unsupported ZIP file."));
    }
  });
}

async function deployZip(request, env, apiHeaders) {
  if (
    !env.CLOUDFLARE_API_TOKEN ||
    !env.CLOUDFLARE_ACCOUNT_ID
  ) {
    return send({ error: "Cloudflare credentials missing." }, 503);
  }

  const form = await request.formData();
  const projectId = form.get("project_id");
  const zip = form.get("file");

  if (
    typeof projectId !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(projectId) ||
    !zip ||
    typeof zip.arrayBuffer !== "function"
  ) {
    return send({
      error: "Project ID and ZIP file required."
    }, 400);
  }

  if (zip.size > 8 * 1024 * 1024) {
    return send({ error: "ZIP must be 8 MB or smaller." }, 413);
  }

  // Verify ownership of the project.
  const check = await fetch(
    `${env.SUPABASE_URL}/rest/v1/projects?id=eq.${encodeURIComponent(projectId)}&select=id,type`,
    { headers: apiHeaders }
  );

  if (!check.ok) {
    throw new Error("Could not verify project.");
  }

  const owned = await check.json();

  if (!owned.length || owned[0].type !== "website") {
    return send({ error: "Website project not found." }, 404);
  }

  let files = await extractZip(
    new Uint8Array(await zip.arrayBuffer())
  );

  // Remove a single enclosing folder if present.
  if (!files["index.html"]) {
    const names = Object.keys(files);
    const roots = [...new Set(names.map(n => n.split("/")[0]))];

    if (
      roots.length === 1 &&
      names.every(n => n.startsWith(roots[0] + "/"))
    ) {
      const prefix = roots[0] + "/";

      files = Object.fromEntries(
        names.map(n => [n.slice(prefix.length), files[n]])
      );
    }
  }

  if (!files["index.html"]) {
    return send({
      error: "ZIP must contain index.html at its root."
    }, 400);
  }

  const account = encodeURIComponent(env.CLOUDFLARE_ACCOUNT_ID);
  const projectName =
    "v-" + projectId.replace(/-/g, "").slice(0, 24);

  const projectPath =
    `/accounts/${account}/pages/projects/${projectName}`;

  // Check whether the Pages project exists.
  const existing = await fetch(CF + projectPath, {
    headers: {
      Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`
    }
  });

  if (existing.status === 404) {
    await cfRequest(
      `/accounts/${account}/pages/projects`,
      env.CLOUDFLARE_API_TOKEN,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: projectName,
          production_branch: "main"
        })
      }
    );
  } else if (!existing.ok) {
    throw new Error("Could not access Pages project.");
  }

  // Obtain short-lived asset upload JWT.
  const tokenData = await cfRequest(
    projectPath + "/upload-token",
    env.CLOUDFLARE_API_TOKEN
  );

  const uploadToken = tokenData.result.jwt;

  const manifest = {};
  const assets = [];

  for (const [path, bytes] of Object.entries(files)) {
    if (!path || path.length > 500) {
      throw new Error("Invalid file path.");
    }

    const encoded = base64(bytes);

    const extension = path.includes(".")
      ? path.split(".").pop().toLowerCase()
      : "";

    const hash = hex(
      blake3(encoder.encode(encoded + extension)).slice(0, 16)
    );

    manifest["/" + path] = hash;

    assets.push({
      base64: true,
      key: hash,
      value: encoded,
      metadata: {
        contentType: mime(path)
      }
    });
  }

  // Check missing assets using the upload JWT.
  const missingData = await cfRequest(
    "/pages/assets/check-missing",
    uploadToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hashes: assets.map(a => a.key)
      })
    }
  );

  const missing = new Set(missingData.result || []);
  const toUpload = assets.filter(a => missing.has(a.key));

  // Upload missing assets in batches.
  for (let i = 0; i < toUpload.length; i += 5) {
    await cfRequest(
      "/pages/assets/upload",
      uploadToken,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toUpload.slice(i, i + 5))
      }
    );
  }

  // Create deployment using the API token, not upload JWT.
  const deploymentForm = new FormData();

  deploymentForm.append(
    "manifest",
    JSON.stringify(manifest)
  );

  const deployment = await cfRequest(
    projectPath + "/deployments",
    env.CLOUDFLARE_API_TOKEN,
    {
      method: "POST",
      body: deploymentForm
    }
  );

  return send({
    success: true,
    message: "Deployment submitted.",
    url: deployment.result?.url || null,
    project: projectName
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      return send({ error: "Backend configuration missing." }, 503);
    }

    const token = request.headers.get("Authorization");

    if (!token?.startsWith("Bearer ")) {
      return send({ error: "Login required." }, 401);
    }

    try {
      const auth = await fetch(
        `${env.SUPABASE_URL}/auth/v1/user`,
        {
          headers: {
            apikey: env.SUPABASE_ANON_KEY,
            Authorization: token
          }
        }
      );

      if (!auth.ok) {
        return send({ error: "Invalid login." }, 401);
      }

      const user = await auth.json();

      const apiHeaders = {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: token,
        "Content-Type": "application/json"
      };

      const endpoint =
        `${env.SUPABASE_URL}/rest/v1/projects`;

      if (
        url.pathname === "/api/projects" &&
        request.method === "GET"
      ) {
        const result = await fetch(
          `${endpoint}?select=*&order=created_at.desc`,
          { headers: apiHeaders }
        );

        return new Response(await result.text(), {
          status: result.status,
          headers: {
            ...cors,
            "Content-Type": "application/json"
          }
        });
      }

      if (
        url.pathname === "/api/projects" &&
        request.method === "POST"
      ) {
        const body = await request.json();

        if (
          typeof body.name !== "string" ||
          !body.name.trim() ||
          body.name.length > 80 ||
          !["website", "python", "node", "telegram", "discord"].includes(body.type)
        ) {
          return send({ error: "Invalid project details." }, 400);
        }

        const result = await fetch(endpoint, {
          method: "POST",
          headers: {
            ...apiHeaders,
            Prefer: "return=representation"
          },
          body: JSON.stringify({
            user_id: user.id,
            name: body.name.trim(),
            type: body.type,
            repo_url: body.repo_url || null
          })
        });

        return new Response(await result.text(), {
          status: result.status,
          headers: {
            ...cors,
            "Content-Type": "application/json"
          }
        });
      }

      if (
        url.pathname === "/api/projects" &&
        request.method === "DELETE"
      ) {
        const id = url.searchParams.get("id");

        if (!id) {
          return send({ error: "Project ID required." }, 400);
        }

        const result = await fetch(
          `${endpoint}?id=eq.${encodeURIComponent(id)}`,
          {
            method: "DELETE",
            headers: apiHeaders
          }
        );

        return send(
          { success: result.ok },
          result.ok ? 200 : result.status
        );
      }

      if (
        url.pathname === "/api/hosting/status" &&
        request.method === "GET"
      ) {
        return send({
          app: "VOIDRYN HOSTING",
          authenticated: true,
          user_id: user.id,
          features: {
            project_management: true,
            zip_upload: true,
            github_public: false,
            github_private: false,
            python_runtime: false,
            node_runtime: false,
            bot_runtime: false
          }
        });
      }

      if (
        url.pathname === "/api/hosting/upload" &&
        request.method === "POST"
      ) {
        return await deployZip(request, env, apiHeaders);
      }

      return send({ error: "Route not found." }, 404);

    } catch (error) {
      return send({
        error: error.message || "Server error."
      }, 500);
    }
  }
};
