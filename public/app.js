
const config = window.VOIDRYN_CONFIG;

const supabaseClient = window.supabase.createClient(
  config.SUPABASE_URL,
  config.SUPABASE_ANON_KEY
);

const message = document.getElementById("message");

let currentProjects = [];

async function workerRequest(path, method = "GET", body = null) {
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) throw error;

  const token = data.session?.access_token;
  if (!token) throw new Error("Please login first.");

  const response = await fetch(config.WORKER_URL + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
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

function setMessage(text) {
  message.textContent = text;
}

function setAuthStatus(text) {
  const status = document.getElementById("authStatus");
  if (status) status.textContent = text;
}

// LOGIN

function showLogin() {
  message.style.display = "flex";

  message.innerHTML = `
    <div class="vr-auth">
      <div class="vr-auth-panel">
        <div class="vr-brand">VOIDRYN<span>.</span></div>
        <div class="vr-tag">CLOUD CONTROL PLATFORM</div>
        <h2>Welcome back.</h2>
        <p>Access your projects and manage your cloud workspace.</p>

        <div class="vr-form">
          <label>Email Address</label>
          <input id="email" type="email" placeholder="you@example.com">

          <label>Password</label>
          <input id="password" type="password" placeholder="Enter password">

          <button class="vr-main-btn" id="loginBtn">LOGIN TO DASHBOARD ↗</button>
          <button class="vr-secondary-btn" id="signupBtn">CREATE NEW ACCOUNT</button>
          <p id="authStatus" class="vr-status"></p>
        </div>

        <div class="vr-auth-footer">
          SECURE ACCESS • VOIDRYN HOSTING
        </div>
      </div>
    </div>
  `;

  document.getElementById("loginBtn").onclick = signIn;
  document.getElementById("signupBtn").onclick = signUp;
}

// SIGNUP

async function signUp() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  if (!email || password.length < 6) {
    setAuthStatus("Enter a valid email and password of at least 6 characters.");
    return;
  }

  setAuthStatus("Creating account...");

  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password
    });

    if (error) throw error;

    if (!data.session) {
      setAuthStatus("Account created. Confirm your email, then login.");
      return;
    }

    await showDashboard(data.user);
  } catch (error) {
    setAuthStatus(error.message);
  }
}

// SIGNIN

async function signIn() {
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;

  if (!email || !password) {
    setAuthStatus("Enter your email and password.");
    return;
  }

  setAuthStatus("Signing in...");

  try {
    const { data, error } =
      await supabaseClient.auth.signInWithPassword({
        email,
        password
      });

    if (error) throw error;

    await showDashboard(data.user);
  } catch (error) {
    setAuthStatus(error.message);
  }
}

// LOGOUT

async function signOut() {
  const { error } = await supabaseClient.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  currentProjects = [];
  showLogin();
}

// DASHBOARD

async function showDashboard(user) {
  message.style.display = "block";

  message.innerHTML = `
    <div class="vr-dashboard">

      <aside class="vr-sidebar">
        <div class="vr-brand">VOIDRYN<span>.</span></div>
        <div class="vr-side-label">WORKSPACE</div>

        <button class="vr-nav active" data-section="overview">◈ Overview</button>
        <button class="vr-nav" data-section="projects">▣ My Projects</button>
        <button class="vr-nav" data-section="create">＋ Create Project</button>
        <button class="vr-nav" data-section="github">⌘ Connect GitHub</button>

        <div class="vr-sidebar-bottom">
          <div class="vr-side-label">ACCOUNT</div>
          <button class="vr-nav" id="logoutBtn">↗ Logout</button>
        </div>
      </aside>

      <section class="vr-main">

        <div class="vr-topbar">
          <div>
            <div class="vr-tag">CONTROL CENTER</div>
            <h2>Dashboard</h2>
          </div>
          <div class="vr-user">
            <span class="vr-online-dot"></span>
            <span id="userEmail"></span>
          </div>
        </div>

        <p id="githubNotice" class="vr-status"></p>

        <div class="vr-welcome">
          <div>
            <span class="vr-tag">YOUR CLOUD WORKSPACE</span>
            <h2>Welcome to <span>VOIDRYN.</span></h2>
            <p>Manage your projects from one place.</p>
          </div>
          <div class="vr-welcome-icon">V.</div>
        </div>

        <div class="vr-stats">
          <div class="vr-stat">
            <span>TOTAL PROJECTS</span>
            <h2 id="totalProjects">0</h2>
          </div>
          <div class="vr-stat">
            <span>ACTIVE PROJECTS</span>
            <h2 id="activeProjects">0</h2>
          </div>
          <div class="vr-stat">
            <span>WORKSPACE</span>
            <h2>READY</h2>
          </div>
        </div>

        <div class="vr-content" id="vrContent">
          <div class="vr-content-heading">
            <div>
              <span class="vr-tag">WORKSPACE</span>
              <h3>Your Projects</h3>
            </div>
            <button class="vr-main-btn vr-small-btn" id="newProjectBtn">
              + NEW PROJECT
            </button>
          </div>
          <div id="projectList" class="vr-project-grid">
            <p>Loading projects...</p>
          </div>
        </div>

        <div class="vr-create-section" id="createSection" hidden>
          <span class="vr-tag">NEW DEPLOYMENT PROJECT</span>
          <h3>Create a Project</h3>
          <p>Register a project in your VOIDRYN workspace.</p>

          <label>Project Name</label>
          <input id="projectName" placeholder="My awesome project">

          <label>Project Type</label>
          <select id="projectType">
            <option value="website">Website</option>
            <option value="python">Python</option>
            <option value="node">Node.js</option>
            <option value="telegram">Telegram Bot</option>
            <option value="discord">Discord Bot</option>
          </select>

          <label>GitHub Repository URL (optional)</label>
          <input id="repoUrl" type="url" placeholder="https://github.com/username/repository">

          <button class="vr-main-btn" id="createBtn">CREATE PROJECT ↗</button>
          <p id="createStatus" class="vr-status"></p>
        </div>

        <div class="vr-create-section" id="githubSection" hidden>
          <span class="vr-tag">SOURCE CONTROL</span>
          <h3>GitHub Integration</h3>
          <p>Connect your GitHub account and browse accessible repositories.</p>

          <div id="githubStatus">Checking connection...</div>

          <button class="vr-main-btn" id="connectGithubBtn">
            CONNECT GITHUB ↗
          </button>

          <button class="vr-secondary-btn" id="loadReposBtn">
            REFRESH REPOSITORIES
          </button>

          <p id="githubError" class="vr-status"></p>

          <h3>Your Repositories</h3>
          <div id="githubRepos">
            <p>Connect GitHub to view repositories.</p>
          </div>
        </div>

        <div class="vr-footer">
          VOIDRYN HOSTING • YOUR PROJECT. YOUR CLOUD.
        </div>

      </section>
    </div>
  `;

  document.getElementById("userEmail").textContent =
    user.email || "User";

  document.getElementById("logoutBtn").onclick = signOut;
  document.getElementById("newProjectBtn").onclick = showCreateSection;
  document.getElementById("createBtn").onclick = createProject;
  document.getElementById("connectGithubBtn").onclick = connectGithub;
  document.getElementById("loadReposBtn").onclick = loadGithubRepos;

  document.querySelectorAll(".vr-nav[data-section]").forEach(button => {
    button.onclick = () => {
      document.querySelectorAll(".vr-nav").forEach(item =>
        item.classList.remove("active")
      );

      button.classList.add("active");

      const section = button.dataset.section;

      if (section === "create") {
        showCreateSection();
      } else if (section === "github") {
        showGithubSection();
      } else {
        showProjectSection();
      }
    };
  });

  const params = new URLSearchParams(window.location.search);

  if (params.get("github") === "connected") {
    document.getElementById("githubNotice").textContent =
      "GitHub account connected. Checking repositories...";
    history.replaceState({}, "", window.location.pathname);
  } else if (params.get("github") === "failed") {
    document.getElementById("githubNotice").textContent =
      "GitHub connection failed. Please try again.";
    history.replaceState({}, "", window.location.pathname);
  }

  await loadProjects();
}

// SECTIONS

function hideSections() {
  document.getElementById("vrContent").hidden = true;
  document.getElementById("createSection").hidden = true;
  document.getElementById("githubSection").hidden = true;
}

function showCreateSection() {
  hideSections();
  document.getElementById("createSection").hidden = false;
}

function showProjectSection() {
  hideSections();
  document.getElementById("vrContent").hidden = false;
}

function showGithubSection() {
  hideSections();
  document.getElementById("githubSection").hidden = false;
  checkGithubStatus();
}

// CONNECT GITHUB

async function connectGithub() {
  const button = document.getElementById("connectGithubBtn");
  const errorBox = document.getElementById("githubError");

  button.disabled = true;
  errorBox.textContent = "Contacting GitHub server...";

  try {
    const result = await workerRequest("/api/github/connect");

    if (!result.authorization_url) {
      errorBox.textContent =
        "Worker response: " + JSON.stringify(result);
      button.disabled = false;
      return;
    }

    window.location.assign(result.authorization_url);

  } catch (error) {
    errorBox.textContent = "Error: " + error.message;
    button.disabled = false;
  }
}

// CHECK GITHUB STATUS

async function checkGithubStatus() {
  const status = document.getElementById("githubStatus");
  const button = document.getElementById("connectGithubBtn");

  status.textContent = "Checking GitHub connection...";

  try {
    const result = await workerRequest("/api/github/status");

    if (result.connected) {
      status.textContent = "Connected as @" + result.username;
      button.textContent = "RECONNECT GITHUB ↗";
      await loadGithubRepos();
    } else {
      status.textContent = "GitHub is not connected.";
      button.textContent = "CONNECT GITHUB ↗";
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

// LOAD GITHUB REPOSITORIES

async function loadGithubRepos() {
  const list = document.getElementById("githubRepos");
  const errorBox = document.getElementById("githubError");

  list.textContent = "Loading repositories...";
  errorBox.textContent = "";

  try {
    const result = await workerRequest("/api/github/repos");

    list.innerHTML = "";

    if (!result.repositories || !result.repositories.length) {
      list.textContent = "No repositories found.";
      return;
    }

    result.repositories.forEach(repo => {
      const card = document.createElement("article");
      card.className = "vr-project-card";

      const name = document.createElement("h3");
      name.textContent = repo.full_name;

      const visibility = document.createElement("p");
      visibility.textContent = repo.private
        ? "PRIVATE REPOSITORY"
        : "PUBLIC REPOSITORY";

      const branch = document.createElement("p");
      branch.textContent =
        "Default branch: " + (repo.default_branch || "Unknown");

      const link = document.createElement("a");
      link.href = repo.html_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "OPEN ON GITHUB ↗";

      card.append(name, visibility, branch, link);
      list.appendChild(card);
    });

  } catch (error) {
    list.textContent = "";
    errorBox.textContent = error.message;
  }
}

// CREATE PROJECT - FIXED ROUTE

async function createProject() {
  const name = document.getElementById("projectName").value.trim();
  const type = document.getElementById("projectType").value;
  const repo = document.getElementById("repoUrl").value.trim();
  const status = document.getElementById("createStatus");
  const button = document.getElementById("createBtn");

  if (!name) {
    status.textContent = "Enter a project name.";
    return;
  }

  if (repo && !/^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(repo)) {
    status.textContent = "Enter a valid GitHub repository URL.";
    return;
  }

  button.disabled = true;
  status.textContent = "Creating project...";

  try {
    await workerRequest("/api/projects", "POST", {
      name,
      type,
      repo_url: repo || null
    });

    document.getElementById("projectName").value = "";
    document.getElementById("repoUrl").value = "";

    status.textContent = "Project created successfully!";
    await loadProjects();
    showProjectSection();

  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

// LOAD PROJECTS - FIXED ROUTE

async function loadProjects() {
  const list = document.getElementById("projectList");
  if (!list) return;

  list.textContent = "Loading projects...";

  try {
    const projects = await workerRequest("/api/projects", "GET");

    if (!Array.isArray(projects)) {
      throw new Error("Unexpected project response.");
    }

    currentProjects = projects;

    document.getElementById("totalProjects").textContent =
      projects.length;

    document.getElementById("activeProjects").textContent =
      projects.filter(project => project.status === "active").length;

    list.innerHTML = "";

    if (!projects.length) {
      const empty = document.createElement("div");
      empty.className = "vr-empty";

      const heading = document.createElement("h3");
      heading.textContent = "No projects yet";

      const paragraph = document.createElement("p");
      paragraph.textContent = "Create your first project to get started.";

      const button = document.createElement("button");
      button.className = "vr-main-btn";
      button.textContent = "CREATE PROJECT +";
      button.onclick = showCreateSection;

      empty.append(heading, paragraph, button);
      list.appendChild(empty);
      return;
    }

    projects.forEach(project => {
      const card = document.createElement("article");
      card.className = "vr-project-card";

      const heading = document.createElement("h3");
      heading.textContent = project.name;

      const type = document.createElement("p");
      type.textContent = "TYPE: " + project.type.toUpperCase();

      const status = document.createElement("span");
      status.className = "vr-project-status";
      status.textContent = project.status || "created";

      const date = document.createElement("p");
      date.textContent = project.created_at
        ? "Created: " + new Date(project.created_at).toLocaleDateString()
        : "Recently created";

      const remove = document.createElement("button");
      remove.className = "vr-delete-btn";
      remove.textContent = "DELETE PROJECT";

      remove.onclick = async () => {
        if (!confirm("Are you sure you want to delete this project?")) return;

        remove.disabled = true;

        try {
          await workerRequest(
            "/api/projects?id=" + encodeURIComponent(project.id),
            "DELETE"
          );
          await loadProjects();
        } catch (error) {
          alert(error.message);
          remove.disabled = false;
        }
      };

      card.append(heading, type, status, date, remove);
      list.appendChild(card);
    });

  } catch (error) {
    list.textContent = error.message;
  }
}

// CHECK SESSION

async function checkSession() {
  try {
    const { data, error } = await supabaseClient.auth.getSession();

    if (error) throw error;

    if (data.session) {
      await showDashboard(data.session.user);
    } else {
      message.style.display = "none";
      showLogin();
    }

  } catch (error) {
    message.style.display = "flex";
    setMessage("Unable to load account: " + error.message);
  }
}

checkSession();
