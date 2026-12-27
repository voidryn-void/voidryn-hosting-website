
const config = window.VOIDRYN_CONFIG;

let supabaseClient = null;

if (
  config &&
  config.SUPABASE_URL &&
  config.SUPABASE_ANON_KEY &&
  window.supabase
) {
  supabaseClient = window.supabase.createClient(
    config.SUPABASE_URL,
    config.SUPABASE_ANON_KEY
  );
}

const message = document.getElementById("message");

function showLogin() {
  if (!supabaseClient) {
    message.textContent =
      "Configuration error. Check public/config.js and refresh.";
    return;
  }

  message.innerHTML = `
    <div class="auth-box">
      <h2>VOIDRYN ACCOUNT</h2>
      <p>Create your account or sign in.</p>

      <input id="email" type="email"
        placeholder="Enter your email" />

      <input id="password" type="password"
        placeholder="Enter password" />

      <button id="signupBtn">CREATE ACCOUNT</button>
      <button id="loginBtn">LOGIN</button>

      <p id="authStatus"></p>
    </div>
  `;

  document.getElementById("signupBtn").onclick = signUp;
  document.getElementById("loginBtn").onclick = signIn;
}

async function signUp() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const status = document.getElementById("authStatus");

  if (!email || password.length < 8) {
    status.textContent =
      "Enter a valid email and password of at least 8 characters.";
    return;
  }

  status.textContent = "Creating account...";

  const { error } = await supabaseClient.auth.signUp({
    email,
    password
  });

  status.textContent = error
    ? error.message
    : "Account request successful. Check your email if confirmation is enabled.";
}

async function signIn() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const status = document.getElementById("authStatus");

  if (!email || !password) {
    status.textContent = "Enter your email and password.";
    return;
  }

  status.textContent = "Signing in...";

  const { data, error } =
    await supabaseClient.auth.signInWithPassword({
      email,
      password
    });

  if (error) {
    status.textContent = error.message;
    return;
  }

  showDashboard(data.user);
}

function showDashboard(user) {
  message.innerHTML = `
    <h2>VOIDRYN DASHBOARD</h2>
    <p id="userEmail"></p>
    <p>Your account is connected.</p>
    <button id="logoutBtn">LOGOUT</button>
  `;

  document.getElementById("userEmail").textContent =
    user.email || "Logged in";

  document.getElementById("logoutBtn").onclick = signOut;
}

async function signOut() {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    message.textContent = error.message;
    return;
  }

  showLogin();
}

async function checkSession() {
  if (!supabaseClient) return;

  const { data } = await supabaseClient.auth.getSession();

  if (data.session) {
    showDashboard(data.session.user);
  }
}

checkSession();

console.log("VOIDRYN HOSTING loaded.");
