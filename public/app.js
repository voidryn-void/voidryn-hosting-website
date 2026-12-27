
function showLogin() {
  const message = document.getElementById("message");
  const config = window.VOIDRYN_CONFIG;

  if (!config || !config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) {
    message.innerHTML = `
      <h2>Configuration Error</h2>
      <p>Please check public/config.js</p>
    `;
    return;
  }

  if (!window.supabase) {
    message.innerHTML = `
      <h2>Connection Error</h2>
      <p>Supabase library could not load. Please refresh.</p>
    `;
    return;
  }

  const client = window.supabase.createClient(
    config.SUPABASE_URL,
    config.SUPABASE_ANON_KEY
  );

  message.innerHTML = `
    <h2>VOIDRYN HOSTING</h2>
    <p>Supabase client initialized.</p>
    <p>Website • Python • Node.js • Telegram • Discord</p>
    <p>Authentication screen is the next step.</p>
  `;

  console.log("VOIDRYN Supabase client initialized:", !!client);
}

console.log("VOIDRYN HOSTING loaded successfully!");
