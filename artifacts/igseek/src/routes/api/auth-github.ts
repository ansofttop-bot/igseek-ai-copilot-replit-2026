import crypto from "node:crypto";

const OAUTH_STATE_COOKIE = "igseek_gh_oauth_state";

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function readCookie(request: Request, name: string): string {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const CALLBACK_SECURITY_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
};

export async function handleGitHubAuth(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const isSecure = url.protocol === "https:";

  const configured = Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim());
  if (request.method === "GET" && (path.endsWith("/status") || (path.endsWith("/url") && !configured))) {
    return Response.json({ hasClientId: configured }, { headers: { "cache-control": "no-store" } });
  }
  if (path.endsWith("/url") && request.method === "GET") {
    const clientId = (process.env.GITHUB_CLIENT_ID || "").trim();
    // Flow's internal permission names are not GitHub OAuth scopes.
    // Use a repository-specific PAT for private data or issue creation.
    const redirectUri = `${url.origin}/api/auth/github/callback`;
    const state = crypto.randomBytes(24).toString("hex");

    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "read:user",
      state,
      allow_signup: "true",
    });

    const authUrl = `https://github.com/login/oauth/authorize?${authParams.toString()}`;
    const cookieParts = [
      `${OAUTH_STATE_COOKIE}=${state}`,
      "HttpOnly",
      "SameSite=Lax",
      "Path=/api/auth/github",
      "Max-Age=600",
      ...(isSecure ? ["Secure"] : []),
    ];

    return new Response(
      JSON.stringify({
        url: authUrl,
        redirectUri,
        hasClientId: configured,
        clientId: clientId ? `${clientId.slice(0, 4)}...` : null,
      }),
      {
        headers: {
          "content-type": "application/json",
          "set-cookie": cookieParts.join("; "),
          "cache-control": "no-store",
        },
      }
    );
  }

  if (path.endsWith("/callback") && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = (url.searchParams.get("state") || "").trim();
    const expectedState = readCookie(request, OAUTH_STATE_COOKIE);
    const error = url.searchParams.get("error");
    const errorDescription = url.searchParams.get("error_description");
    const clearCookie = `${OAUTH_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/auth/github; Max-Age=0${isSecure ? "; Secure" : ""}`;

    const escHtml = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    if (error) {
      const errHtml = `
        <!DOCTYPE html>
        <html>
          <head><title>GitHub Auth Failed</title></head>
          <body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;background:#0f0f11;color:#fff;margin:0;">
            <div style="text-align:center;padding:24px;">
              <h2 style="color:#ef4444;">GitHub Authorization Error</h2>
              <p style="color:#a1a1aa;font-size:14px;">${escHtml(errorDescription || error)}</p>
              <button onclick="window.close()" style="background:#27272a;color:#fff;border:none;padding:8px 16px;border-radius:8px;cursor:pointer;margin-top:16px;">Close Window</button>
            </div>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'GITHUB_OAUTH_ERROR', error: ${safeInlineJson(String(error).slice(0, 120))} }, window.location.origin);
              }
            </script>
          </body>
        </html>
      `;
      return new Response(errHtml, {
        headers: { ...CALLBACK_SECURITY_HEADERS, "set-cookie": clearCookie },
      });
    }

    if (!state || !expectedState || !timingSafeEqualStr(state, expectedState)) {
      const csrfHtml = `<!DOCTYPE html><html><head><title>Invalid OAuth State</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;background:#0f0f11;color:#fff;margin:0;"><div style="text-align:center;padding:24px;"><h2 style="color:#ef4444;">Invalid or Expired OAuth State</h2><p style="color:#a1a1aa;font-size:14px;">Please restart GitHub sign-in from the app.</p></div><script>if (window.opener) { window.opener.postMessage({ type: 'GITHUB_OAUTH_ERROR', error: 'invalid_state' }, window.location.origin); }</script></body></html>`;
      return new Response(csrfHtml, {
        status: 400,
        headers: { ...CALLBACK_SECURITY_HEADERS, "set-cookie": clearCookie },
      });
    }

    if (!code) {
      return new Response("Missing authorization code", {
        status: 400,
        headers: { "set-cookie": clearCookie },
      });
    }

    let token = "";
    let userProfile: any = null;

    const clientId = (process.env.GITHUB_CLIENT_ID || "").trim();
    const clientSecret = (process.env.GITHUB_CLIENT_SECRET || "").trim();

    if (clientId && clientSecret) {
      try {
        const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            code,
          }),
        });

        if (tokenRes.ok) {
          const tokenData = await tokenRes.json();
          token = tokenData.access_token || "";

          if (token) {
            const userRes = await fetch("https://api.github.com/user", {
              headers: {
                Authorization: `Bearer ${token}`,
                "User-Agent": "IGseek-Flow",
                Accept: "application/vnd.github.v3+json",
              },
            });
            if (userRes.ok) {
              const rawUser = await userRes.json();
              userProfile = {
                login: rawUser?.login,
                name: rawUser?.name || rawUser?.login,
                avatar_url: rawUser?.avatar_url,
                html_url: rawUser?.html_url,
                public_repos: rawUser?.public_repos,
                bio: rawUser?.bio,
                followers: rawUser?.followers,
              };
            }
          }
        }
      } catch (err) {
        console.error("Failed to exchange GitHub code:", err);
      }
    }

    if (!token || !userProfile?.login) {
      return new Response(`<!DOCTYPE html><title>GitHub</title><p>GitHub sign-in failed. Please reconnect or use a personal access token.</p>
        <script>window.opener?.postMessage({type:'GITHUB_OAUTH_ERROR',error:'authorization_failed'},window.location.origin)</script>`, {
        status: 502, headers: { ...CALLBACK_SECURITY_HEADERS, "set-cookie": clearCookie },
      });
    }

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>GitHub Authorization Complete</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
              display: flex;
              align-items: center;
              justify-content: center;
              height: 100vh;
              background: #09090b;
              color: #f4f4f5;
              margin: 0;
            }
            .card {
              text-align: center;
              background: #18181b;
              border: 1px solid #27272a;
              border-radius: 16px;
              padding: 32px;
              max-width: 360px;
              box-shadow: 0 10px 30px rgba(0,0,0,0.5);
            }
            .icon { font-size: 40px; margin-bottom: 12px; }
            h2 { margin: 0 0 8px 0; font-size: 18px; }
            p { font-size: 13px; color: #a1a1aa; margin: 0 0 20px 0; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="icon">✅</div>
            <h2>Authorization Successful</h2>
            <p>Your GitHub account is connected to IGseek. This window will close automatically.</p>
          </div>
          <script>
            try {
              if (window.opener) {
                window.opener.postMessage({
                  type: 'GITHUB_OAUTH_SUCCESS',
                  token: ${safeInlineJson(token || "")},
                  user: ${userProfile ? safeInlineJson(userProfile) : "null"}
                }, window.location.origin);
                setTimeout(() => window.close(), 600);
              } else {
                window.location.href = '/app';
              }
            } catch (e) {
              window.close();
            }
          </script>
        </body>
      </html>
    `;

    return new Response(html, {
      headers: { ...CALLBACK_SECURITY_HEADERS, "set-cookie": clearCookie },
    });
  }

  if (path.endsWith("/verify") && request.method === "POST") {
    try {
      const body = await request.json();
      const token = body?.token?.trim();

      if (!token) {
        return new Response(JSON.stringify({ error: "No token provided" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }

      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${token}`,
          "User-Agent": "IGseek-Flow",
          Accept: "application/vnd.github.v3+json",
        },
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        return new Response(
          JSON.stringify({
            valid: false,
            error: errJson.message || "Invalid or expired GitHub token",
          }),
          { status: 401, headers: { "content-type": "application/json" } }
        );
      }

      const user = await res.json();
      return new Response(
        JSON.stringify({
          valid: true,
          user: {
            login: user.login,
            name: user.name || user.login,
            avatar_url: user.avatar_url,
            html_url: user.html_url,
            public_repos: user.public_repos,
            bio: user.bio,
            followers: user.followers,
          },
        }),
        { headers: { "content-type": "application/json" } }
      );
    } catch (err: any) {
      return new Response(JSON.stringify({ error: err.message || "Token verification error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
  }

  return new Response("Not Found", { status: 404 });
}
