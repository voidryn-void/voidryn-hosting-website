function showLogin() {
  const message = document.getElementById("message");

  const config = window.VOIDRYN_CONFIG;

  if (!config || !config.SUPABASE_URL) {
    message.innerHTML = `
      <h2>Configuration Error</h2>
      <p>Update SUPABASE_URL in VOIDRYN config.js</p>
    `;
    return;
  }

  message.innerHTML = `
    <h2>VOIDRYN HOSTING</h2>
    <p>Supabase configuration loaded successfully!</p>
    <p>Website • Python • Node.js • Bots</p>
    <p>Authentication setup is the next step.</p>
  `;
}

console.log("VOIDRYN HOSTING loaded successfully!");
