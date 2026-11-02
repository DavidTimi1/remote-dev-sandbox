// Pocket IDE - Core Interactive App Logic
document.addEventListener("DOMContentLoaded", () => {
  
  // ---------------- State Store ----------------
  const state = {
    activeTab: "tab-files",
    activeSession: "default",
    repoPath: "",
    model: "vertex_ai/gemini-2.5-flash",
    filesTree: [],
    authToken: localStorage.getItem("devbot_token") || "",
    isTelegram: Boolean(window.Telegram?.WebApp?.initData),
    
    // Dual Buffer Engine
    buffers: {
      A: { path: null, content: "", originalContent: "", isEditing: false },
      B: { path: null, content: "", originalContent: "", isEditing: false }
    },
    lastActiveBuffer: "A" // 'A' or 'B'
  };

  // Check URL parameters for token or deep-linked file
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("token")) {
    state.authToken = urlParams.get("token");
    localStorage.setItem("devbot_token", state.authToken);
  }
  const deepLinkFile = urlParams.get("file");
  const deepLinkSession = urlParams.get("session");

  // ---------------- DOM References ----------------
  // Header & Navigation
  const headerSessionName = document.getElementById("header-session-name");
  const optionsDropdown = document.getElementById("options-dropdown");
  const btnOptionsMenu = document.getElementById("btn-options-menu");
  const closeOptions = document.getElementById("close-options");
  const btnRevertQuick = document.getElementById("btn-revert-quick");
  const dockTabs = document.querySelectorAll(".dock-tab");
  const tabViews = document.querySelectorAll(".tab-view");

  // Sidebar File Explorer
  const sidebarDrawer = document.getElementById("sidebar-drawer");
  const sidebarBackdrop = document.getElementById("sidebar-backdrop");
  const btnToggleSidebar = document.getElementById("btn-toggle-sidebar");
  const btnOpenSidebar = document.getElementById("btn-open-sidebar");
  const closeSidebar = document.getElementById("close-sidebar");
  const sidebarRepoName = document.getElementById("sidebar-repo-name");
  const fileSearchInput = document.getElementById("file-search-input");
  const fileTreeContainer = document.getElementById("file-tree");
  const desktopFileTree = document.getElementById("desktop-file-tree");
  const btnRefreshTreeDesktop = document.getElementById("btn-refresh-tree-desktop");

  // File Buffers UI
  const bufferIndicator = document.getElementById("buffer-indicator");
  const noFilesPlaceholder = document.getElementById("no-files-placeholder");
  const panelA = document.getElementById("panel-buffer-A");
  const panelB = document.getElementById("panel-buffer-B");

  // AI Agent UI
  const chatFeed = document.getElementById("chat-feed");
  const agentForm = document.getElementById("agent-form");
  const agentInput = document.getElementById("agent-input");
  const agentModelTag = document.getElementById("agent-model-tag");

  // Terminal UI
  const terminalFeed = document.getElementById("terminal-feed");
  const terminalForm = document.getElementById("terminal-form");
  const terminalInput = document.getElementById("terminal-input");
  const btnClearTerminal = document.getElementById("btn-clear-terminal");

  // Modals
  const modalLogs = document.getElementById("modal-logs");
  const modalSessions = document.getElementById("modal-sessions");
  const modalModel = document.getElementById("modal-model");
  const modalDiff = document.getElementById("modal-diff");
  const modalAuth = document.getElementById("modal-auth");
  const formAuth = document.getElementById("form-auth");
  const inputAuthToken = document.getElementById("input-auth-token");

  // ---------------- API Client with Security Headers ----------------
  async function apiCall(endpoint, method = "GET", body = null) {
    try {
      const headers = { "Content-Type": "application/json" };
      
      // Attach Telegram initData if available
      if (window.Telegram?.WebApp?.initData) {
        headers["x-telegram-init-data"] = window.Telegram.WebApp.initData;
      }
      
      // Attach Bearer token if present
      if (state.authToken) {
        headers["Authorization"] = `Bearer ${state.authToken}`;
        headers["x-devbot-token"] = state.authToken;
      }

      const options = { method, headers };
      if (body) options.body = JSON.stringify(body);
      
      const res = await fetch(endpoint, options);
      if (res.status === 401) {
        // Prompt for auth token if unauthenticated
        modalAuth.classList.remove("hidden");
        return { error: "Authentication required" };
      }
      return await res.json();
    } catch (err) {
      console.error(`API Error (${endpoint}):`, err);
      return { error: err.message };
    }
  }

  // ---------------- Initialization ----------------
  async function initApp() {
    // If running inside Telegram, notify ready
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.ready();
      window.Telegram.WebApp.expand();
    }

    if (deepLinkSession) {
      await apiCall("/api/sessions/switch", "POST", { name: deepLinkSession });
    }

    await checkAuthAndLoad();
    setupEventListeners();
  }

  async function checkAuthAndLoad() {
    const authStatus = await apiCall("/api/auth/status");
    if (!authStatus.authenticated && !state.isTelegram && !state.authToken) {
      modalAuth.classList.remove("hidden");
      return;
    }

    await fetchServerStatus();
    await fetchFileTree();

    if (deepLinkFile) {
      openFileInDualBuffer(deepLinkFile);
    }
  }

  async function fetchServerStatus() {
    const data = await apiCall("/api/status");
    if (data && !data.error) {
      state.activeSession = data.active_session || "default";
      state.repoPath = data.repo || "";
      state.model = data.model || "vertex_ai/gemini-2.5-flash";

      headerSessionName.textContent = state.activeSession;
      if (sidebarRepoName) sidebarRepoName.textContent = state.repoPath;
      if (agentModelTag) agentModelTag.textContent = state.model.split("/").pop();
    }
  }

  async function fetchFileTree() {
    fileTreeContainer.innerHTML = `<div class="empty-state">Loading workspace tree...</div>`;
    if (desktopFileTree) desktopFileTree.innerHTML = `<div class="empty-state">Loading...</div>`;

    const data = await apiCall("/api/files/tree");
    if (data && data.files) {
      state.filesTree = data.files;
      renderFileTree(state.filesTree);
    } else {
      fileTreeContainer.innerHTML = `<div class="empty-state">Failed to load files</div>`;
      if (desktopFileTree) desktopFileTree.innerHTML = `<div class="empty-state">Failed</div>`;
    }
  }

  // ---------------- Navigation & Tabs ----------------
  function switchTab(tabId) {
    state.activeTab = tabId;
    tabViews.forEach(view => {
      if (view.id === tabId) {
        view.classList.remove("hidden");
        view.classList.add("active");
      } else {
        view.classList.add("hidden");
        view.classList.remove("active");
      }
    });

    dockTabs.forEach(tab => {
      if (tab.dataset.tab === tabId) {
        tab.classList.add("active");
      } else {
        tab.classList.remove("active");
      }
    });
  }

  // ---------------- Sidebar Drawer & Desktop Tree ----------------
  function openSidebar() {
    sidebarDrawer.classList.remove("hidden");
    sidebarBackdrop.classList.remove("hidden");
  }

  function closeSidebarDrawer() {
    sidebarDrawer.classList.add("hidden");
    sidebarBackdrop.classList.add("hidden");
  }

  function renderFileTree(files) {
    if (!files || files.length === 0) {
      fileTreeContainer.innerHTML = `<div class="empty-state">No files found in repo</div>`;
      if (desktopFileTree) desktopFileTree.innerHTML = `<div class="empty-state">No files</div>`;
      return;
    }

    const html = files.map(file => `
      <div class="file-tree-item" data-path="${escapeHtml(file.path)}">
        <span>📄</span>
        <span>${escapeHtml(file.path)}</span>
      </div>
    `).join("");

    fileTreeContainer.innerHTML = html;
    if (desktopFileTree) desktopFileTree.innerHTML = html;

    const bindClicks = (container, closeDrawer) => {
      container.querySelectorAll(".file-tree-item").forEach(item => {
        item.addEventListener("click", () => {
          const filePath = item.dataset.path;
          openFileInDualBuffer(filePath);
          if (closeDrawer) closeSidebarDrawer();
        });
      });
    };

    bindClicks(fileTreeContainer, true);
    if (desktopFileTree) bindClicks(desktopFileTree, false);
  }

  fileSearchInput.addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    const filtered = state.filesTree.filter(f => f.path.toLowerCase().includes(q));
    renderFileTree(filtered);
  });

  // ---------------- Dual Buffer File Management ----------------
  async function openFileInDualBuffer(filePath) {
    const fileData = await apiCall(`/api/files/read?path=${encodeURIComponent(filePath)}`);
    if (fileData.error) {
      alert(`Error reading file: ${fileData.error}`);
      return;
    }

    // Buffer Slot Selection Logic:
    // If A empty -> A
    // Else if B empty -> B
    // Else replace lastActiveBuffer ('A' or 'B')
    let targetSlot = "A";
    if (!state.buffers.A.path) {
      targetSlot = "A";
    } else if (!state.buffers.B.path) {
      targetSlot = "B";
    } else {
      targetSlot = state.lastActiveBuffer;
    }

    state.buffers[targetSlot] = {
      path: filePath,
      content: fileData.content,
      originalContent: fileData.content,
      isEditing: false
    };
    state.lastActiveBuffer = targetSlot;

    updateBuffersUI();
    switchTab("tab-files");
  }

  function setActiveFocus(slot) {
    state.lastActiveBuffer = slot;
    if (slot === "A") {
      panelA.classList.add("active-focus");
      panelB.classList.remove("active-focus");
    } else if (slot === "B") {
      panelB.classList.add("active-focus");
      panelA.classList.remove("active-focus");
    }
  }

  function updateBuffersUI() {
    const countA = state.buffers.A.path ? 1 : 0;
    const countB = state.buffers.B.path ? 1 : 0;
    const totalOpen = countA + countB;

    bufferIndicator.textContent = `${totalOpen} / 2 Files Open`;

    if (totalOpen === 0) {
      noFilesPlaceholder.classList.remove("hidden");
      panelA.classList.add("hidden");
      panelB.classList.add("hidden");
    } else {
      noFilesPlaceholder.classList.add("hidden");

      // Render Panel A
      if (state.buffers.A.path) {
        panelA.classList.remove("hidden");
        document.getElementById("path-buffer-A").textContent = state.buffers.A.path;
        document.getElementById("view-buffer-A").querySelector("code").textContent = state.buffers.A.content;
        document.getElementById("edit-buffer-A").value = state.buffers.A.content;
      } else {
        panelA.classList.add("hidden");
      }

      // Render Panel B
      if (state.buffers.B.path) {
        panelB.classList.remove("hidden");
        document.getElementById("path-buffer-B").textContent = state.buffers.B.path;
        document.getElementById("view-buffer-B").querySelector("code").textContent = state.buffers.B.content;
        document.getElementById("edit-buffer-B").value = state.buffers.B.content;
      } else {
        panelB.classList.add("hidden");
      }

      setActiveFocus(state.lastActiveBuffer);
    }
  }

  // Panel Buffer Actions & Focus Listeners
  [panelA, panelB].forEach(panel => {
    panel.addEventListener("click", () => {
      const slot = panel.dataset.buffer;
      setActiveFocus(slot);
    });
  });

  // Close Buffer buttons
  document.getElementById("btn-close-A").addEventListener("click", (e) => {
    e.stopPropagation();
    state.buffers.A = { path: null, content: "", originalContent: "", isEditing: false };
    if (state.buffers.B.path) state.lastActiveBuffer = "B";
    updateBuffersUI();
  });

  document.getElementById("btn-close-B").addEventListener("click", (e) => {
    e.stopPropagation();
    state.buffers.B = { path: null, content: "", originalContent: "", isEditing: false };
    if (state.buffers.A.path) state.lastActiveBuffer = "A";
    updateBuffersUI();
  });

  // Edit / View Toggle
  function toggleEditMode(slot) {
    const buf = state.buffers[slot];
    if (!buf.path) return;
    buf.isEditing = !buf.isEditing;

    const viewElem = document.getElementById(`view-buffer-${slot}`);
    const editElem = document.getElementById(`edit-buffer-${slot}`);
    const btnEdit = document.getElementById(`btn-edit-${slot}`);
    const btnSave = document.getElementById(`btn-save-${slot}`);

    if (buf.isEditing) {
      viewElem.classList.add("hidden");
      editElem.classList.remove("hidden");
      btnEdit.textContent = "View";
      btnSave.classList.remove("hidden");
    } else {
      viewElem.classList.remove("hidden");
      editElem.classList.add("hidden");
      btnEdit.textContent = "Edit";
      btnSave.classList.add("hidden");
    }
  }

  document.getElementById("btn-edit-A").addEventListener("click", (e) => { e.stopPropagation(); toggleEditMode("A"); });
  document.getElementById("btn-edit-B").addEventListener("click", (e) => { e.stopPropagation(); toggleEditMode("B"); });

  // Save File Edits
  async function saveFileBuffer(slot) {
    const buf = state.buffers[slot];
    if (!buf.path) return;
    const newContent = document.getElementById(`edit-buffer-${slot}`).value;

    const res = await apiCall("/api/files/save", "POST", { path: buf.path, content: newContent });
    if (res.error) {
      alert(`Save failed: ${res.error}`);
    } else {
      buf.content = newContent;
      buf.originalContent = newContent;
      toggleEditMode(slot);
      updateBuffersUI();
    }
  }

  document.getElementById("btn-save-A").addEventListener("click", (e) => { e.stopPropagation(); saveFileBuffer("A"); });
  document.getElementById("btn-save-B").addEventListener("click", (e) => { e.stopPropagation(); saveFileBuffer("B"); });

  // Ask Aider About Buffer File
  document.querySelectorAll(".btn-ask-aider-file").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const slot = btn.dataset.buffer;
      const buf = state.buffers[slot];
      if (buf.path) {
        agentInput.value = `Refactor file '${buf.path}': `;
        switchTab("tab-agent");
        agentInput.focus();
      }
    });
  });

  // ---------------- AI Agent Chat Feed ----------------
  function appendChatMessage(sender, text) {
    const msgDiv = document.createElement("div");
    msgDiv.className = `chat-message ${sender}`;
    msgDiv.innerHTML = `
      <div class="avatar">${sender === "user" ? "👤" : "🤖"}</div>
      <div class="bubble">${escapeHtml(text)}</div>
    `;
    chatFeed.appendChild(msgDiv);
    chatFeed.scrollTop = chatFeed.scrollHeight;
    return msgDiv;
  }

  agentForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const prompt = agentInput.value.trim();
    if (!prompt) return;

    appendChatMessage("user", prompt);
    agentInput.value = "";

    const loadingMsg = appendChatMessage("bot", "⏳ Processing with Gemini & Aider...");

    const data = await apiCall("/api/aider", "POST", { prompt });
    loadingMsg.remove();

    if (data.error) {
      appendChatMessage("bot", `❌ Error: ${data.error}`);
    } else {
      const output = data.antigravity_msg || data.output || "Execution completed.";
      appendChatMessage("bot", output);
      fetchFileTree();
    }
  });

  document.querySelectorAll(".chip-btn[data-prompt]").forEach(chip => {
    chip.addEventListener("click", () => {
      agentInput.value = chip.dataset.prompt;
      agentForm.dispatchEvent(new Event("submit"));
    });
  });

  document.getElementById("chip-prompt-active-file").addEventListener("click", () => {
    const activeSlot = state.lastActiveBuffer;
    const activeBuf = state.buffers[activeSlot];
    if (activeBuf && activeBuf.path) {
      agentInput.value = `Explain and optimize file '${activeBuf.path}'`;
      agentForm.dispatchEvent(new Event("submit"));
    } else {
      alert("No active file open in buffer.");
    }
  });

  // ---------------- Terminal Command Execution ----------------
  function appendTerminalLine(text, type = "output") {
    const line = document.createElement("div");
    line.className = `terminal-line ${type}`;
    line.textContent = text;
    terminalFeed.appendChild(line);
    terminalFeed.scrollTop = terminalFeed.scrollHeight;
  }

  terminalForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cmd = terminalInput.value.trim();
    if (!cmd) return;

    appendTerminalLine(`$ ${cmd}`, "cmd");
    terminalInput.value = "";

    const res = await apiCall("/api/sh", "POST", { cmd });
    if (res.error) {
      appendTerminalLine(`Error: ${res.error}`, "error");
    } else {
      appendTerminalLine(res.output || "Done.", res.code === 0 ? "output" : "error");
    }
  });

  btnClearTerminal.addEventListener("click", () => {
    terminalFeed.innerHTML = `<div class="terminal-line system">Terminal cleared. Ready for commands.</div>`;
  });

  document.querySelectorAll(".terminal-chips .chip-btn[data-cmd]").forEach(chip => {
    chip.addEventListener("click", () => {
      terminalInput.value = chip.dataset.cmd;
      terminalForm.dispatchEvent(new Event("submit"));
    });
  });

  // ---------------- Diff & Rollback Handlers ----------------
  async function openDiffModal() {
    modalDiff.classList.remove("hidden");
    const metaElem = document.getElementById("diff-meta");
    const container = document.getElementById("diff-container");
    metaElem.textContent = "Loading git diff...";
    container.textContent = "Please wait...";

    const data = await apiCall("/api/diff");
    if (data.error) {
      metaElem.textContent = "Error loading diff";
      container.textContent = data.error;
      return;
    }

    const files = data.files || [];
    metaElem.textContent = `Changed Files: ${files.length} • Net Lines: +${data.total_added} / -${data.total_deleted}`;
    container.textContent = data.patch || "Working tree clean. No changes recorded.";
  }

  async function triggerRevert() {
    if (!confirm("Are you sure you want to rollback the last commit? This runs 'git reset --hard HEAD~1'.")) {
      return;
    }
    const res = await apiCall("/api/revert", "POST");
    if (res.error || res.status === "error") {
      alert(`Revert failed: ${res.error || res.output}`);
    } else {
      alert(`Rollback complete! Reverted commit ${res.reverted_sha || ''}.`);
      modalDiff.classList.add("hidden");
      await fetchServerStatus();
      await fetchFileTree();
    }
  }

  btnRevertQuick.addEventListener("click", triggerRevert);
  document.getElementById("btn-revert-from-modal").addEventListener("click", triggerRevert);

  // ---------------- Options Dropdown & Modals ----------------
  btnOptionsMenu.addEventListener("click", () => {
    optionsDropdown.classList.toggle("hidden");
  });
  closeOptions.addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
  });

  document.getElementById("opt-view-diff").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    openDiffModal();
  });
  document.getElementById("opt-revert-commit").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    triggerRevert();
  });
  document.getElementById("opt-view-logs").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    openLogsModal();
  });
  document.getElementById("opt-switch-session").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    openSessionsModal();
  });
  document.getElementById("opt-model-config").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    modalModel.classList.remove("hidden");
  });
  document.getElementById("opt-git-status").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    switchTab("tab-terminal");
    terminalInput.value = "git status";
    terminalForm.dispatchEvent(new Event("submit"));
  });
  document.getElementById("opt-refresh-files").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    fetchFileTree();
  });
  document.getElementById("opt-auth-token").addEventListener("click", () => {
    optionsDropdown.classList.add("hidden");
    modalAuth.classList.remove("hidden");
  });

  if (btnRefreshTreeDesktop) {
    btnRefreshTreeDesktop.addEventListener("click", () => fetchFileTree());
  }

  // Auth Form Submit
  formAuth.addEventListener("submit", async (e) => {
    e.preventDefault();
    const tokenVal = inputAuthToken.value.trim();
    if (!tokenVal) return;

    const res = await apiCall("/api/auth/login", "POST", { token: tokenVal });
    if (res.status === "authenticated") {
      state.authToken = tokenVal;
      localStorage.setItem("devbot_token", tokenVal);
      modalAuth.classList.add("hidden");
      await checkAuthAndLoad();
    } else {
      alert("Invalid access token. Please verify DEVBOT_AUTH_TOKEN.");
    }
  });

  // Modal Close Buttons
  document.querySelectorAll(".close-modal").forEach(btn => {
    btn.addEventListener("click", () => {
      const modalId = btn.dataset.modal;
      document.getElementById(modalId).classList.add("hidden");
    });
  });

  // Logs Modal Operations
  async function openLogsModal(action = "tail") {
    modalLogs.classList.remove("hidden");
    const container = document.getElementById("logs-container");
    container.textContent = "Loading logs...";
    const data = await apiCall(`/api/logs?action=${action}`);
    container.textContent = data.logs || "No logs.";
  }

  document.getElementById("btn-logs-tail").addEventListener("click", () => openLogsModal("tail"));
  document.getElementById("btn-logs-all").addEventListener("click", () => openLogsModal("all"));
  document.getElementById("btn-logs-clear").addEventListener("click", async () => {
    await apiCall("/api/logs?action=clear");
    openLogsModal("tail");
  });

  // Sessions Modal Operations
  async function openSessionsModal() {
    modalSessions.classList.remove("hidden");
    const listElem = document.getElementById("sessions-list");
    listElem.innerHTML = "Loading sessions...";

    const data = await apiCall("/api/sessions");
    if (data && data.sessions) {
      listElem.innerHTML = Object.entries(data.sessions).map(([name, info]) => `
        <div class="session-item ${name === data.active ? 'current' : ''}">
          <div>
            <strong>${escapeHtml(name)}</strong> ${name === data.active ? '(Active)' : ''}<br/>
            <small style="color: var(--text-muted);">${escapeHtml(info.repo)}</small>
          </div>
          ${name !== data.active ? `<button class="pill-btn btn-switch-session" data-name="${escapeHtml(name)}">Switch</button>` : ''}
        </div>
      `).join("");

      listElem.querySelectorAll(".btn-switch-session").forEach(btn => {
        btn.addEventListener("click", async () => {
          await apiCall("/api/sessions/switch", "POST", { name: btn.dataset.name });
          modalSessions.classList.add("hidden");
          await fetchServerStatus();
          await fetchFileTree();
        });
      });
    }
  }

  document.getElementById("form-new-session").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("new-session-name").value.trim();
    const repo = document.getElementById("new-session-repo").value.trim();
    if (!name || !repo) return;

    const res = await apiCall("/api/sessions/new", "POST", { name, repo });
    if (res.error) {
      alert(`Error creating session: ${res.error}`);
    } else {
      modalSessions.classList.add("hidden");
      await fetchServerStatus();
      await fetchFileTree();
    }
  });

  // Save Model Choice
  document.getElementById("btn-save-model").addEventListener("click", async () => {
    const choice = document.querySelector("input[name='model_choice']:checked").value;
    const res = await apiCall("/api/sessions/model", "POST", { model: choice });
    if (res.error) {
      alert(`Error updating model: ${res.error}`);
    } else {
      modalModel.classList.add("hidden");
      await fetchServerStatus();
    }
  });

  // Event Listeners for Navigation & Sidebar
  dockTabs.forEach(tab => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  btnToggleSidebar.addEventListener("click", openSidebar);
  btnOpenSidebar.addEventListener("click", openSidebar);
  closeSidebar.addEventListener("click", closeSidebarDrawer);
  sidebarBackdrop.addEventListener("click", closeSidebarDrawer);

  function escapeHtml(str) {
    if (!str) return "";
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // Start App
  initApp();
});
