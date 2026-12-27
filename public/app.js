
const config = window.VOIDRYN_CONFIG;

const supabaseClient = window.supabase.createClient(
  config.SUPABASE_URL,
  config.SUPABASE_ANON_KEY
);

const message = document.getElementById("message");

function showMessage(text) {
  message.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = text;
  message.appendChild(p);
}

async function workerRequest(path, method = "GET", body = null) {
  const { data, error } = await supabaseClient.auth.getSession();

  if (error) throw error;

  const token = data.session?.access_token;

  if (!token) throw new Error("Please login first.");

  const response = await fetch(config.WORKER_URL + path, {
    method,
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json"
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Request failed");
  }

  return result;
}

function showLogin() {
  message.innerHTML = `
    <div class="auth-box">
      <h2>VOIDRYN HOSTING</h2>
      <input id="email" type="email" placeholder="Email">
      <input id="password" type="password" placeholder="Password">
      <button id="signupBtn">SIGN UP</button>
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

  if (!email || password.length < 6) {
    status.textContent = "Enter email and password (minimum 6 characters).";
    return;
  }

  status.textContent = "Creating account...";

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password
  });

  if (error) {
    status.textContent = error.message;
    return;
  }

  if (!data.session) {
    status.textContent = "Check your email to confirm your account, then login.";
    return;
  }

  showDashboard(data.user);
}

async function signIn() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const status = document.getElementById("authStatus");

  status.textContent = "Logging in...";

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    status.textContent = error.message;
    return;
  }

  showDashboard(data.user);
}

async function signOut() {
  await supabaseClient.auth.signOut();
  showLogin();
}

async function createProject() {
  const name = document.getElementById("projectName").value.trim();
  const type = document.getElementById("projectType").value;
  const repo = document.getElementById("repoUrl").value.trim();

  if (!name) {
    showMessage("Enter a project name.");
    return;
  }

  try {
    await workerRequest("/", "POST", {
      name,
      type,
      repo_url: repo || null
    });

    await loadProjects();
  } catch (error) {
    showMessage(error.message);
  }
}

async function loadProjects() {
  try {
    const projects = await workerRequest("/", "GET");

    message.innerHTML = `
      <h2>Your Projects</h2>
      <div id="projectList"></div>
    `;

    const list = document.getElementById("projectList");

    if (!projects.length) {
      list.textContent = "No projects created yet.";
      return;
    }

    projects.forEach(project => {
      const card = document.createElement("div");
      const heading = document.createElement("h3");
      const details = document.createElement("p");
      const status = document.createElement("p");
      const remove = document.createElement("button");

      heading.textContent = project.name;
      details.textContent = "Type: " + project.type;
      status.textContent = "Status: " + project.status;
      remove.textContent = "DELETE";

      remove.onclick = async () => {
        if (!confirm("Delete this project?")) return;

        try {
          await workerRequest(
            "/?id=" + encodeURIComponent(project.id),
            "DELETE"
          );
          await loadProjects();
        } catch (error) {
          showMessage(error.message);
        }
      };

      card.append(heading, details, status, remove);
      list.appendChild(card);
    });
  } catch (error) {
    showMessage(error.message);
  }
}

async function showDashboard(user) {
  message.innerHTML = `
    <h2>VOIDRYN DASHBOARD</h2>
    <p id="userEmail"></p>

    <input id="projectName" placeholder="Project name">

    <select id="projectType">
      <option value="website">Website</option>
      <option value="python">Python</option>
      <option value="node">Node.js</option>
      <option value="telegram">Telegram Bot</option>
      <option value="discord">Discord Bot</option>
    </select>

    <input id="repoUrl" placeholder="GitHub repository URL">

    <button id="createBtn">CREATE PROJECT</button>
    <button id="refreshBtn">REFRESH PROJECTS</button>
    <button id="logoutBtn">LOGOUT</button>

    <div id="projectList"></div>
  `;

  document.getElementById("userEmail").textContent = user.email || "";

  document.getElementById("createBtn").onclick = createProject;
  document.getElementById("refreshBtn").onclick = loadProjects;
  document.getElementById("logoutBtn").onclick = signOut;

  await loadProjects();
}

async function checkSession() {
  const { data } = await supabaseClient.auth.getSession();

  if (data.session) {
    showDashboard(data.session.user);
  } else {
    showLogin();
  }
}

checkSession();
