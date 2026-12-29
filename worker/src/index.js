
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const SITE = "https://voidryn-void.github.io/voidryn-hosting-website/";
const CALLBACK = "https://fragrant-rain-52edvoidryn-hosting-worker.tycoonvikas5.workers.dev/github/callback";
const API = "2022-11-28";

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" }
  });
}

async function githubFetch(url, token, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "VOIDRYN-HOSTING",
      "X-GitHub-Api-Version": API,
      ...options.headers
    }
  });
}

async function encryptionKey(secret) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );

  return crypto.subtle.importKey(
    "raw",
    hash,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptToken(value, secret) {
  const key = await encryptionKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value)
  );

  return JSON.stringify({
    iv: Array.from(iv),
    data: Array.from(new Uint8Array(encrypted))
  });
}

async function decryptToken(value, secret) {
  const item = JSON.parse(value);
  const key = await encryptionKey(secret);

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(item.iv) },
    key,
    new Uint8Array(item.data)
  );

  return new TextDecoder().decode(decrypted);
}

async function getUser(request, env) {
  const authorization = request.headers.get("Authorization");

  if (!authorization?.startsWith("Bearer ")) return null;

  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: authorization
    }
  });

  if (!response.ok) return null;
  return response.json();
}

async function saveGithubToken(env, userId, tokenData, profile) {
  const saved = {
    access_token: tokenData.access_token,
    username: profile.login
  };

  const encrypted = await encryptToken(
    JSON.stringify(saved),
    env.GITHUB_ENCRYPTION_KEY
  );

  await env.GITHUB_KV.put(`github:${userId}`, encrypted);
}

async function githubCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (url.searchParams.has("error") || !code || !state) {
    return Response.redirect(`${SITE}?github=failed`, 302);
  }

  const userId = await env.GITHUB_KV.get(`state:${state}`);

  if (!userId) {
    return new Response("Invalid or expired authorization request.", {
      status: 400
    });
  }

  await env.GITHUB_KV.delete(`state:${state}`);

  const tokenResponse = await fetch(
    "https://github.com/login/oauth/access_token",
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: CALLBACK
      })
    }
  );

  const tokenData = await tokenResponse.json();

  if (!tokenResponse.ok || !tokenData.access_token) {
    return Response.redirect(`${SITE}?github=failed`, 302);
  }

  const profileResponse = await githubFetch(
    "https://api.github.com/user",
    tokenData.access_token
  );

  if (!profileResponse.ok) {
    return Response.redirect(`${SITE}?github=failed`, 302);
  }

  const profile = await profileResponse.json();

  await saveGithubToken(env, userId, tokenData, profile);

  return Response.redirect(`${SITE}?github=connected`, 302);
}

async function githubConnection(env, userId) {
  const value = await env.GITHUB_KV.get(`github:${userId}`);
  if (!value) return null;

  return JSON.parse(
    await decryptToken(value, env.GITHUB_ENCRYPTION_KEY)
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    try {
      if (path === "/github/callback" && request.method === "GET") {
        if (
          !env.GITHUB_KV ||
          !env.GITHUB_CLIENT_ID ||
          !env.GITHUB_CLIENT_SECRET ||
          !env.GITHUB_ENCRYPTION_KEY
        ) {
          return new Response("GitHub configuration missing.", {
            status: 503
          });
        }

        return await githubCallback(request, env);
      }

      if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
        return reply({ error: "Supabase configuration missing" }, 503);
      }

      const user = await getUser(request, env);

      if (!user) {
        return reply({ error: "Login required" }, 401);
      }

      const authorization = request.headers.get("Authorization");
      const userId = user.id;

      if (path === "/api/github/connect" && request.method === "GET") {
        if (!env.GITHUB_KV || !env.GITHUB_CLIENT_ID) {
          return reply({ error: "GitHub configuration missing" }, 503);
        }

        const state = crypto.randomUUID();

        await env.GITHUB_KV.put(
          `state:${state}`,
          userId,
          { expirationTtl: 600 }
        );

        const authUrl = new URL(
          "https://github.com/login/oauth/authorize"
        );

        authUrl.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
        authUrl.searchParams.set("redirect_uri", CALLBACK);
        authUrl.searchParams.set("state", state);

        return reply({
          authorization_url: authUrl.toString()
        });
      }

      if (path === "/api/github/status" && request.method === "GET") {
        const connection = await githubConnection(env, userId);

        return reply({
          connected: !!connection,
          username: connection?.username || null
        });
      }

      if (path === "/api/github/repos" && request.method === "GET") {
        const connection = await githubConnection(env, userId);

        if (!connection) {
          return reply({ error: "GitHub not connected" }, 401);
        }

        const response = await githubFetch(
          "https://api.github.com/user/repos?sort=updated&per_page=100",
          connection.access_token
        );

        const data = await response.json();

        if (!response.ok) {
          return reply({
            error: "GitHub repository request failed",
            detail: data
          }, response.status);
        }

        return reply({
          repositories: data.map(repo => ({
            id: repo.id,
            name: repo.name,
            full_name: repo.full_name,
            private: repo.private,
            html_url: repo.html_url,
            default_branch: repo.default_branch
          }))
        });
      }

      const projectsUrl = `${env.SUPABASE_URL}/rest/v1/projects`;

      const headers = {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: authorization,
        "Content-Type": "application/json"
      };

      if (path === "/api/projects" && request.method === "GET") {
        const response = await fetch(
          `${projectsUrl}?select=*&order=created_at.desc`,
          { headers }
        );

        return new Response(await response.text(), {
          status: response.status,
          headers: {
            ...CORS,
            "Content-Type": "application/json"
          }
        });
      }

      if (path === "/api/projects" && request.method === "POST") {
        const body = await request.json();

        if (
          typeof body.name !== "string" ||
          !body.name.trim() ||
          body.name.trim().length > 80 ||
          !["website", "python", "node", "telegram", "discord"].includes(body.type)
        ) {
          return reply({ error: "Invalid project details" }, 400);
        }

        const response = await fetch(projectsUrl, {
          method: "POST",
          headers: {
            ...headers,
            Prefer: "return=representation"
          },
          body: JSON.stringify({
            user_id: userId,
            name: body.name.trim(),
            type: body.type,
            repo_url: body.repo_url || null
          })
        });

        return new Response(await response.text(), {
          status: response.status,
          headers: {
            ...CORS,
            "Content-Type": "application/json"
          }
        });
      }

      if (path === "/api/projects" && request.method === "DELETE") {
        const id = url.searchParams.get("id");

        if (!id) return reply({ error: "Project ID required" }, 400);

        const response = await fetch(
          `${projectsUrl}?id=eq.${encodeURIComponent(id)}`,
          {
            method: "DELETE",
            headers
          }
        );

        return reply({ success: response.ok }, response.ok ? 200 : response.status);
      }

      if (path === "/api/hosting/status" && request.method === "GET") {
        return reply({
          app: "VOIDRYN HOSTING",
          status: "online",
          features: {
            project_management: true,
            github_connection: true,
            github_repository_listing: true,
            zip_upload: false,
            python_runtime: false,
            node_runtime: false,
            bot_runtime: false
          }
        });
      }

      return reply({ error: "Route not found", path }, 404);

    } catch (error) {
      return reply({
        error: "Worker error",
        detail: error.message
      }, 500);
    }
  }
};
