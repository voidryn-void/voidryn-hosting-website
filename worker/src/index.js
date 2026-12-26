const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const headers = {
      ...cors,
      "Content-Type": "application/json"
    };

    const send = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });

    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      return send({ error: "Backend configuration missing" }, 503);
    }

    const token = request.headers.get("Authorization");

    if (!token || !token.startsWith("Bearer ")) {
      return send({ error: "Login required" }, 401);
    }

    try {
      const auth = await fetch(
        `${env.SUPABASE_URL}/auth/v1/user`,
        {
          headers: {
            "apikey": env.SUPABASE_ANON_KEY,
            "Authorization": token
          }
        }
      );

      if (!auth.ok) return send({ error: "Invalid login" }, 401);

      const user = await auth.json();

      const apiHeaders = {
        "apikey": env.SUPABASE_ANON_KEY,
        "Authorization": token,
        "Content-Type": "application/json"
      };

      const endpoint =
        `${env.SUPABASE_URL}/rest/v1/projects`;

      if (request.method === "GET") {
        const result = await fetch(
          `${endpoint}?select=*&order=created_at.desc`,
          { headers: apiHeaders }
        );

        return new Response(await result.text(), {
          status: result.status,
          headers
        });
      }

      if (request.method === "POST") {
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
            "Prefer": "return=representation"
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
          headers
        });
      }

      if (request.method === "DELETE") {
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

      return send({ error: "Method not allowed" }, 405);

    } catch {
      return send({ error: "Server error" }, 500);
    }
  }
};
