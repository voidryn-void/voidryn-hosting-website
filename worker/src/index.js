
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const CALLBACK =
  "https://fragrant-rain-52edvoidryn-hosting-worker.tycoonvikas5.workers.dev/github/callback";

const SITE =
  "https://voidryn-void.github.io/voidryn-hosting-website/";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });

async function encrypt(text, secret) {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );

  const key = await crypto.subtle.importKey(
    "raw", raw, "AES-GCM", false, ["encrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(text)
  );

  return btoa(
    String.fromCharCode(...iv, ...new Uint8Array(encrypted))
  );
}

async function decrypt(value, secret) {
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  const iv = bytes.slice(0, 12);
  const data = bytes.slice(12);

  const raw = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret)
  );

  const key = await crypto.subtle.importKey(
    "raw", raw, "AES-GCM", false, ["decrypt"]
  );

  const result = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    data
  );

  return new TextDecoder().decode(result);
}

async function githubCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (error || !code || !state) {
    return Response.redirect(SITE + "?github=failed", 302);
  }

  const stateKey = "state:" + state;
  const userId = await env.GITHUB_KV.get(stateKey);

  if (!userId) {
    return new Response("Invalid or expired GitHub authorization.", {
      status: 400
    });
  }

  await env.GITHUB_KV.delete(stateKey);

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
    return Response.redirect(SITE + "?github=failed", 302);
  }

  const profileResponse = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: "Bearer " + tokenData.access_token,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10",
      "User-Agent": "VOIDRYN-HOSTING"
    }
  });

  if (!profileResponse.ok) {
    return Response.redirect(SITE + "?github=failed", 302);
  }

  const profile = await profileResponse.json();

  const saved = {
    access_token: tokenData.access_token,
    refresh_token: tokenData.refresh_token || null,
    expires_at: Date.now() + (Number(tokenData.expires_in || 28800) * 1000),
    refresh_expires_at: Date.now() +
      (Number(tokenData.refresh_token_expires_in || 0) * 1000),
    login: profile.login
  };

  const encrypted = await encrypt(
    JSON.stringify(saved),
    env.GITHUB_ENCRYPTION_KEY
  );

  await env.GITHUB_KV.put("token:" + userId, encrypted);

  return Response.redirect(SITE + "?github=connected", 302);
}

async function getGithubToken(env, userId) {
  const saved = await env.GITHUB_KV.get("token:" + userId);

  if (!saved) return null;

  let data = JSON.parse(
    await decrypt(saved, env.GITHUB_ENCRYPTION_KEY)
  );

  if (data.expires_at < Date.now() + 60000) {
    if (!data.refresh_token) return null;

    const response = await fetch(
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
          grant_type: "refresh_token",
          refresh_token: data.refresh_token
        })
      }
    );

    const refreshed = await response.json();

    if (!response.ok || !refreshed.access_token) return null;

    data.access_token = refreshed.access_token;
    data.refresh_token = refreshed.refresh_token || data.refresh_token;
    data.expires_at = Date.now() +
      (Number(refreshed.expires_in || 28800) * 1000);

    const encrypted = await encrypt(
      JSON.stringify(data),
      env.GITHUB_ENCRYPTION_KEY
    );

    await env.GITHUB_KV.put("token:" + userId, encrypted);
  }

  return data;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (url.pathname === "/github/callback" && request.method === "GET") {
      try {
        if (!env.GITHUB_KV || !env.GITHUB_CLIENT_ID ||
            !env.GITHUB_CLIENT_SECRET || !env.GITHUB_ENCRYPTION_KEY) {
          return new Response("GitHub configuration missing.", {
            status: 503
          });
        }

        return await githubCallback(request, env);
      } catch {
        return new Response("GitHub connection failed.", { status: 500 });
      }
    }

    const send = json;

    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      return send({ error: "Backend configuration missing" }, 503);
    }

    const token = request.headers.get("Authorization");

    if (!token?.startsWith("Bearer ")) {
      return send({ error: "Login required" }, 401);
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

      if (!auth.ok) return send({ error: "Invalid login" }, 401);

      const user = await auth.json();

      const apiHeaders = {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: token,
        "Content-Type": "application/json"
      };

      const endpoint = `${env.SUPABASE_URL}/rest/v1/projects`;

      // GitHub connection: return authorization URL.
      if (url.pathname === "/api/github/connect" &&
          request.method === "GET") {

        if (!env.GITHUB_KV || !env.GITHUB_CLIENT_ID) {
          return send({ error: "GitHub configuration missing" }, 503);
        }

        const state = crypto.randomUUID();

        await env.GITHUB_KV.put(
          "state:" + state,
          user.id,
          { expirationTtl: 600 }
        );

        const authorize = new URL(
          "https://github.com/login/oauth/authorize"
        );

        authorize.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
        authorize.searchParams.set("redirect_uri", CALLBACK);
        authorize.searchParams.set("state", state);

        return send({ authorization_url: authorize.toString() });
      }

      // GitHub connection status.
      if (url.pathname === "/api/github/status" &&
          request.method === "GET") {

        const saved = await env.GITHUB_KV.get("token:" + user.id);

        if (!saved) return send({ connected: false });

        const data = JSON.parse(
          await decrypt(saved, env.GITHUB_ENCRYPTION_KEY)
        );

        return send({
          connected: true,
          username: data.login
        });
      }

      // List repositories accessible to this GitHub App.
      if (url.pathname === "/api/github/repos" &&
          request.method === "GET") {

        const data = await getGithubToken(env, user.id);

        if (!data) {
          return send({
            error: "GitHub not connected or authorization expired."
          }, 401);
        }

        const response = await fetch(
          "https://api.github.com/user/repos?visibility=all&affiliation=owner,collaborator,organization_member&sort=updated&per_page=100",
          {
            headers: {
              Authorization: "Bearer " + data.access_token,
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2026-03-10",
              "User-Agent": "VOIDRYN-HOSTING"
            }
          }
        );

        const repos = await response.json();

        if (!response.ok) {
          return send({ error: "Could not load repositories." }, response.status);
        }

        return send({
          repositories: repos.map(repo => ({
            id: repo.id,
            name: repo.name,
            full_name: repo.full_name,
            private: repo.private,
            html_url: repo.html_url,
            default_branch: repo.default_branch
          }))
        });
      }

      // Existing project management.
      const projectRoute =
        url.pathname === "/" ||
        url.pathname === "/api/projects";

      if (projectRoute && request.method === "GET") {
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

      if (projectRoute && request.method === "POST") {
        const body = await request.json();

        if (
          typeof body.name !== "string" ||
          !body.name.trim() ||
          body.name.length > 80 ||
          !["website", "python", "node", "telegram", "discord"].includes(body.type)
        ) {
          return send({ error: "Invalid project details" }, 400);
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

      if (projectRoute && request.method === "DELETE") {
        const id = url.searchParams.get("id");

        if (!id) return send({ error: "Project ID required" }, 400);

        const result = await fetch(
          `${endpoint}?id=eq.${encodeURIComponent(id)}`,
          {
            method: "DELETE",
            headers: apiHeaders
          }
        );

        return send({ success: result.ok }, result.ok ? 200 : result.status);
      }

      if (url.pathname === "/api/hosting/status" &&
          request.method === "GET") {
        return send({
          app: "VOIDRYN HOSTING",
          authenticated: true,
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

      return send({ error: "Route not found" }, 404);

    } catch {
      return send({ error: "Server error" }, 500);
    }
  }
};
