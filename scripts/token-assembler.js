/*
 * Foundry V13 Module for making simple tokens through body and head graphic available from some of the tokens packs out there.
 * You will need to organize your body and head graphic in two different folder structures
 * sub folders within those are treated as categories for the editor
 */

var TA_MODULE_ID = "token-assembler";

async function taCollectImagesRecursive(dirPath, rootDir) {
  const FP = taGetFilePicker();
  const validExt = [".png", ".webp", ".jpg", ".jpeg", ".avif"];
  const normalizedRoot = decodeURIComponent(rootDir).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const results = [];

  async function walk(currentDir) {
    const cleanCurrent = decodeURIComponent(currentDir).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    let res;
    try {
      res = await FP.browse("data", cleanCurrent);
    } catch (_err) {
      return;
    }

    const relFolder =
      cleanCurrent === normalizedRoot
        ? ""
        : cleanCurrent.startsWith(normalizedRoot + "/")
          ? cleanCurrent.slice(normalizedRoot.length + 1)
          : cleanCurrent;

    for (const fileSrc of res.files || []) {
      if (validExt.some((ext) => fileSrc.toLowerCase().endsWith(ext))) {
        const cleanFile = decodeURIComponent(fileSrc);
        results.push({
          src: fileSrc,
          name: cleanFile.split("/").pop(),
          category: relFolder
        });
      }
    }

    for (const subDir of res.dirs || []) {
      await walk(subDir);
    }
  }

  await walk(dirPath);
  return results;
}

function taGetFilePicker() {
  return foundry.applications.apps.FilePicker?.implementation ?? FilePicker;
}

function taCanEditActor(actor) {
  if (!actor) return false;
  if (game.user.isGM) return true;
  return game.settings.get(TA_MODULE_ID, "allowPlayers") && actor.isOwner;
}

globalThis.openTokenAssembler = function openTokenAssembler(actor) {
  const target = actor ?? canvas?.tokens?.controlled?.[0]?.actor ?? game.user?.character ?? null;
  if (!target) {
    ui.notifications.warn("Select a token on the canvas or pass an Actor to openTokenAssembler(actor).");
    return null;
  }
  if (!taCanEditActor(target)) {
    ui.notifications.warn("You do not have permission to assemble a token for this actor.");
    return null;
  }
  const app = new TokenAssemblerApp(target);
  app.render({ force: true });
  return app;
};

class TokenAssemblerApp extends foundry.applications.api.HandlebarsApplicationMixin(
  foundry.applications.api.ApplicationV2
) {
  static DEFAULT_OPTIONS = {
    id: "token-assembler-app",
    classes: ["token-assembler"],
    window: {
      title: "Token Assembler",
      resizable: false
    },
    position: {
      width: 680,
      height: "auto"
    },
    actions: {
      selectBody: TokenAssemblerApp._onSelectBody,
      selectHead: TokenAssemblerApp._onSelectHead,
      resetHead: TokenAssemblerApp._onResetHead,
      saveToken: TokenAssemblerApp._onSaveToken
    }
  };

  static PARTS = {
    main: {
      template: `modules/${TA_MODULE_ID}/templates/builder.hbs`
    }
  };

 
  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.bodyMode = "standard"; // "standard" | "alt"
    this.standardBodyItems = [];
    this.altBodyItems = [];
    this.headItems = [];
    this.selectedBodyCategory = "__all__";
    this.selectedHeadCategory = "__all__";
    this.selectedBody = null;
    this.selectedHead = null;
    this.headX = 0;
    this.headY = 0;
    this.headScale = 1.0;
    this.headAngle = 0;
    this.alsoSetPortrait = true;
    this._bodyImg = null;
    this._headImg = null;
  }

  _getActiveBodyItems() {
    return this.bodyMode === "alt" ? this.altBodyItems : this.standardBodyItems;
  }

  async _loadAssets() {
    const bodiesDir = game.settings.get(TA_MODULE_ID, "bodiesDir") || "tokens/bodies";
    const altBodiesDir = game.settings.get(TA_MODULE_ID, "altBodiesDir") || "SW-Actors";
    const headsDir = game.settings.get(TA_MODULE_ID, "headsDir") || "tokens/heads";

    this.standardBodyItems = await taCollectImagesRecursive(bodiesDir, bodiesDir);
    if (!this.standardBodyItems.length) {
      ui.notifications.warn(`Token Assembler: no images found in bodies directory "${bodiesDir}".`);
    }

    this.altBodyItems = await taCollectImagesRecursive(altBodiesDir, altBodiesDir);

    this.headItems = await taCollectImagesRecursive(headsDir, headsDir);
    if (!this.headItems.length) {
      ui.notifications.warn(`Token Assembler: no images found in heads directory "${headsDir}".`);
    }

    const initialBodies = this._getActiveBodyItems();
    this.selectedBody = initialBodies[0]?.src ?? null;
    this.selectedHead = this.headItems[0]?.src ?? null;
    await this._loadSelectedImages();
  }

  async _prepareContext() {
    if (!this.standardBodyItems.length && !this.altBodyItems.length && !this.headItems.length) {
      await this._loadAssets();
    }

    const activeBodyItems = this._getActiveBodyItems();
    const bodyCategories = [...new Set(activeBodyItems.map((i) => i.category).filter(Boolean))].sort();
    const headCategories = [...new Set(this.headItems.map((i) => i.category).filter(Boolean))].sort();

    const filteredBodies =
      this.selectedBodyCategory === "__all__"
        ? activeBodyItems
        : activeBodyItems.filter((i) => i.category === this.selectedBodyCategory);

    const filteredHeads =
      this.selectedHeadCategory === "__all__"
        ? this.headItems
        : this.headItems.filter((i) => i.category === this.selectedHeadCategory);

    return {
      actorName: this.actor.name,
      isStandardBodies: this.bodyMode === "standard",
      isAltBodies: this.bodyMode === "alt",
      bodyCategories: bodyCategories.map((cat) => {
        const label = decodeURIComponent(cat);
        return {
          value: cat,
          label,
          selected: cat === this.selectedBodyCategory
        };
      }),
      headCategories: headCategories.map((cat) => {
        const label = decodeURIComponent(cat);
        return {
          value: cat,
          label,
          selected: cat === this.selectedHeadCategory
        };
      }),
      allBodiesSelected: this.selectedBodyCategory === "__all__",
      allHeadsSelected: this.selectedHeadCategory === "__all__",
      bodies: filteredBodies.map((item) => ({
        src: item.src,
        name: item.name,
        active: item.src === this.selectedBody
      })),
      heads: filteredHeads.map((item) => ({
        src: item.src,
        name: item.name,
        active: item.src === this.selectedHead
      })),
      headX: this.headX,
      headY: this.headY,
      headScale: this.headScale,
      headAngle: this.headAngle,
      alsoSetPortrait: this.alsoSetPortrait
    };
  }
  
  async _loadSelectedImages() {
    this._bodyImg = this.selectedBody ? await this._fetchImage(this.selectedBody) : null;
    this._headImg = this.selectedHead ? await this._fetchImage(this.selectedHead) : null;
  }

  _fetchImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  _fetchImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);
    this._bindControls();
    this._redrawCanvas();
  }

_bindControls() {
    const root = this.element;
    if (!root) return;

    const bodyCatSelect = root.querySelector('select[name="bodyCategory"]');
    const headCatSelect = root.querySelector('select[name="headCategory"]');

    bodyCatSelect?.addEventListener("change", (e) => {
      this.selectedBodyCategory = e.target.value;
      this.render();
    });

    headCatSelect?.addEventListener("change", (e) => {
      this.selectedHeadCategory = e.target.value;
      this.render();
    });

    root.querySelectorAll('input[name="bodyMode"]').forEach((radio) => {
      radio.addEventListener("change", async (e) => {
        if (!e.target.checked) return;
        this.bodyMode = e.target.value === "alt" ? "alt" : "standard";
        this.selectedBodyCategory = "__all__";
        const pool = this._getActiveBodyItems();
        this.selectedBody = pool[0]?.src ?? null;
        this._bodyImg = this.selectedBody ? await this._fetchImage(this.selectedBody) : null;
        this.render();
      });
    });

    const canvas = root.querySelector("canvas.ta-preview");
    const xInput = root.querySelector('input[name="headX"]');
    const yInput = root.querySelector('input[name="headY"]');
    const scaleInput = root.querySelector('input[name="headScale"]');
    const angleInput = root.querySelector('input[name="headAngle"]');
    const portraitCheck = root.querySelector('input[name="alsoSetPortrait"]');

    const syncLabels = () => {
      const xLabel = root.querySelector(".ta-val-x");
      const yLabel = root.querySelector(".ta-val-y");
      const scaleLabel = root.querySelector(".ta-val-scale");
      const angleLabel = root.querySelector(".ta-val-angle");
      if (xLabel) xLabel.textContent = `${this.headX}px`;
      if (yLabel) yLabel.textContent = `${this.headY}px`;
      if (scaleLabel) scaleLabel.textContent = `${Math.round(this.headScale * 100)}%`;
      if (angleLabel) angleLabel.textContent = `${this.headAngle}°`;
    };

    syncLabels();

    xInput?.addEventListener("input", (e) => {
      this.headX = Number(e.target.value);
      syncLabels();
      this._redrawCanvas();
    });

    yInput?.addEventListener("input", (e) => {
      this.headY = Number(e.target.value);
      syncLabels();
      this._redrawCanvas();
    });

    scaleInput?.addEventListener("input", (e) => {
      this.headScale = Number(e.target.value);
      syncLabels();
      this._redrawCanvas();
    });

    angleInput?.addEventListener("input", (e) => {
      this.headAngle = Number(e.target.value);
      syncLabels();
      this._redrawCanvas();
    });

    portraitCheck?.addEventListener("change", (e) => {
      this.alsoSetPortrait = e.target.checked;
    });

    let dragging = false;
    let startMouseX = 0;
    let startMouseY = 0;
    let startHeadX = 0;
    let startHeadY = 0;

    canvas?.addEventListener("pointerdown", (e) => {
      dragging = true;
      startMouseX = e.clientX;
      startMouseY = e.clientY;
      startHeadX = this.headX;
      startHeadY = this.headY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas?.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = canvas.getBoundingClientRect();
      const ratio = canvas.width / rect.width;
      this.headX = Math.round(startHeadX + (e.clientX - startMouseX) * ratio);
      this.headY = Math.round(startHeadY + (e.clientY - startMouseY) * ratio);
      if (xInput) xInput.value = this.headX;
      if (yInput) yInput.value = this.headY;
      syncLabels();
      this._redrawCanvas();
    });

    canvas?.addEventListener("pointerup", () => {
      dragging = false;
    });

    canvas?.addEventListener("wheel", (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.03 : -0.03;
      this.headScale = Math.min(2.5, Math.max(0.2, Number((this.headScale + delta).toFixed(2))));
      if (scaleInput) scaleInput.value = this.headScale;
      syncLabels();
      this._redrawCanvas();
    }, { passive: false });
  }

  _redrawCanvas() {
    const canvas = this.element?.querySelector("canvas.ta-preview");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const size = this._bodyImg
      ? Math.max(this._bodyImg.naturalWidth, this._bodyImg.naturalHeight, 256)
      : 512;

    canvas.width = size;
    canvas.height = size;
    ctx.clearRect(0, 0, size, size);

    if (this._bodyImg) {
      const bw = this._bodyImg.naturalWidth;
      const bh = this._bodyImg.naturalHeight;
      ctx.drawImage(this._bodyImg, (size - bw) / 2, (size - bh) / 2, bw, bh);
    }

    if (this._headImg) {
      const hw = this._headImg.naturalWidth * this.headScale;
      const hh = this._headImg.naturalHeight * this.headScale;
      const centerX = size / 2 + this.headX;
      const centerY = size / 2 + this.headY;

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate((this.headAngle * Math.PI) / 180);
      ctx.drawImage(this._headImg, -hw / 2, -hh / 2, hw, hh);
      ctx.restore();
    }
  }

  static async _onSelectBody(event, target) {
    this.selectedBody = target.dataset.src;
    this._bodyImg = await this._fetchImage(this.selectedBody);
    this.render();
  }

  static async _onSelectHead(event, target) {
    this.selectedHead = target.dataset.src;
    this._headImg = await this._fetchImage(this.selectedHead);
    this.render();
  }

  static _onResetHead() {
    this.headX = 0;
    this.headY = 0;
    this.headScale = 1.0;
    this.headAngle = 0;
    this.render();
  }

  static async _onSaveToken() {
    const canvas = this.element?.querySelector("canvas.ta-preview");
    if (!canvas) return;

    const outputDir = game.settings.get(TA_MODULE_ID, "outputDir") || "tokens/assembled";
    const FP = taGetFilePicker();

    try {
      await FP.createDirectory("data", outputDir);
    } catch (_err) {
      // Directory already exists
    }

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.92));
    const safeName = this.actor.name.slugify({ strict: true }) || this.actor.id;
    const fileName = `${safeName}-${Date.now()}.webp`;
    const file = new File([blob], fileName, { type: "image/webp" });

    const uploadRes = await FP.upload("data", outputDir, file);
    if (!uploadRes?.path) {
      ui.notifications.error("Token Assembler: failed to upload assembled token.");
      return;
    }

    const updateData = {
      "prototypeToken.texture.src": uploadRes.path
    };
    if (this.alsoSetPortrait) {
      updateData.img = uploadRes.path;
    }

    await this.actor.update(updateData);

    const activeTokens = this.actor.getActiveTokens?.(true) ?? [];
    for (const tokenItem of activeTokens) {
      const doc = tokenItem?.document ?? tokenItem;
      if (typeof doc?.update === "function") {
        await doc.update({ "texture.src": uploadRes.path });
      }
    }

    ui.notifications.info(`Saved assembled token for ${this.actor.name}`);
    this.close();
  }
}

Hooks.once("init", () => {
  game.settings.register(TA_MODULE_ID, "bodiesDir", {
    name: "Bodies Directory",
    hint: "Folder in User Data containing body base images.",
    scope: "world",
    config: true,
    type: String,
    default: "tokens/bodies",
    filePicker: "folder"
  });
  game.settings.register(TA_MODULE_ID, "altBodiesDir", {
    name: "Alternate bodies Directory",
    hint: "Folder in User Data containing full token images so you can use them to stamp heads upon them.",
    scope: "world",
    config: true,
    type: String,
    default: "SW-Actors",
    filePicker: "folder"
  });

  game.settings.register(TA_MODULE_ID, "headsDir", {
    name: "Heads Directory",
    hint: "Folder in User Data containing head images.",
    scope: "world",
    config: true,
    type: String,
    default: "tokens/heads",
    filePicker: "folder"
  });

  game.settings.register(TA_MODULE_ID, "outputDir", {
    name: "Token Output Directory",
    hint: "Folder in User Data where combined tokens are saved.",
    scope: "world",
    config: true,
    type: String,
    default: "tokens/assembled",
    filePicker: "folder"
  });

  game.settings.register(TA_MODULE_ID, "allowPlayers", {
    name: "Allow Players to Assemble Tokens",
    hint: "Lets players open Token Assembler for Actors they own (requires File Browse and File Upload permissions for Players).",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });
  
  let taHandlingPlayerSettingPrompt = false;

  game.settings.register(TA_MODULE_ID, "allowPlayers", {
    name: "Allow Players to Assemble Tokens",
    hint: "Lets players open Token Assembler for Actors they own. Toggling prompts to grant or revoke File Browse and File Upload rights for Players.",
    scope: "world",
    config: true,
    type: Boolean,
    default: false,
    onChange: async (enabled) => {
      if (!game.user.isGM || taHandlingPlayerSettingPrompt) return;
      taHandlingPlayerSettingPrompt = true;
      try {
        if (enabled) {
          const allowed = await taPromptEnablePlayers();
          if (!allowed) {
            await game.settings.set(TA_MODULE_ID, "allowPlayers", false);
          }
        } else {
          await taPromptDisablePlayers();
        }
      } finally {
        taHandlingPlayerSettingPrompt = false;
      }
    }
  });
  
});

const TA_PLAYER_PERMISSIONS = ["FILES_BROWSE", "FILES_UPLOAD", "TOKEN_CONFIGURE"];

function taGetPermissionsSnapshot() {
  const raw = game.permissions?.toObject?.() ?? game.permissions ?? game.settings.get("core", "permissions") ?? {};
  return foundry.utils.deepClone(raw);
}

function taGetPlayerFilePermissionStatus() {
  const perms = taGetPermissionsSnapshot();
  const playerRole = CONST?.USER_ROLES?.PLAYER ?? 1;

  const states = TA_PLAYER_PERMISSIONS.map((key) =>
    Array.isArray(perms[key]) ? perms[key].includes(playerRole) : null
  );

  if (states.every((s) => s === null)) {
    return { confirmed: false, hasBrowse: null, hasAll: false, hasAny: false };
  }

  const hasBrowse = Array.isArray(perms.FILES_BROWSE)
    ? perms.FILES_BROWSE.includes(playerRole)
    : null;

  return {
    confirmed: hasBrowse !== null,
    hasBrowse,
    hasAll: states.every((s) => s === true),
    hasAny: states.some((s) => s === true)
  };
}

async function taSetPlayerFilePermissions(grant) {
  const perms = taGetPermissionsSnapshot();
  const playerRole = CONST?.USER_ROLES?.PLAYER ?? 1;

  for (const key of TA_PLAYER_PERMISSIONS) {
    const current = Array.isArray(perms[key]) ? perms[key] : [];
    if (grant) {
      if (!current.includes(playerRole)) {
        perms[key] = [...current, playerRole].sort((a, b) => a - b);
      }
    } else {
      perms[key] = current.filter((role) => role !== playerRole);
    }
  }

  await game.settings.set("core", "permissions", perms);
}

async function taPromptEnablePlayers() {
  const { hasAll } = taGetPlayerFilePermissionStatus();
  if (hasAll) return true;

  const DialogV2 = foundry.applications.api.DialogV2;
  const confirmed = await DialogV2.confirm({
    window: { title: "Token Assembler — Player Permissions" },
    content: `
      <p>Allowing players to assemble and adjust their tokens requires <strong>File Browse</strong>, <strong>File Upload</strong>, and <strong>Configure Token Settings</strong> permissions for the <strong>Player</strong> role.</p>
      <p>Grant these permissions to Players now?</p>
    `,
    yes: { label: "Yes, Grant & Enable" },
    no: { label: "No, Keep Disabled" },
    rejectClose: false
  });

  if (!confirmed) return false;

  try {
    await taSetPlayerFilePermissions(true);
    ui.notifications.info("Token Assembler: granted File Browse, File Upload, and Configure Token Settings to Players.");
    return true;
  } catch (_err) {
    ui.notifications.warn("Token Assembler: could not update core permissions automatically. Check Configure Permissions in User Management.");
    return false;
  }
}

async function taPromptDisablePlayers() {
  const { hasAny } = taGetPlayerFilePermissionStatus();
  if (!hasAny) return;

  const DialogV2 = foundry.applications.api.DialogV2;
  const revoke = await DialogV2.confirm({
    window: { title: "Token Assembler — Revoke Player Permissions" },
    content: `
      <p>Player token assembly has been disabled.</p>
      <p>Do you also want to revoke <strong>File Browse</strong>, <strong>File Upload</strong>, and <strong>Configure Token Settings</strong> permissions from the <strong>Player</strong> role?</p>
    `,
    yes: { label: "Yes, Revoke Permissions" },
    no: { label: "No, Leave As Is" },
    rejectClose: false
  });

  if (!revoke) return;

  try {
    await taSetPlayerFilePermissions(false);
    ui.notifications.info("Token Assembler: revoked File Browse, File Upload, and Configure Token Settings from Players.");
  } catch (_err) {
    ui.notifications.warn("Token Assembler: could not update core permissions automatically. Check Configure Permissions in User Management.");
  }
}

function taOpenPrototypeTokenConfig(actor, sheet = null, root = null) {
  const protoToken = actor?.prototypeToken;
  if (!protoToken) return;

  if (protoToken.sheet) {
    protoToken.sheet.render({ force: true });
    return;
  }

  const nativeBtn = root?.querySelector?.('.window-header .configure-token, .window-header [data-action="configureToken"]');
  if (nativeBtn) {
    nativeBtn.click();
    return;
  }

  if (typeof sheet?._onConfigureToken === "function") {
    sheet._onConfigureToken(new Event("click"));
    return;
  }

  const SheetCls =
    CONFIG?.Token?.prototypeSheetClass ??
    foundry.applications.sheets?.PrototypeTokenConfig ??
    foundry.applications.sheets?.TokenConfig;

  if (!SheetCls) {
    ui.notifications.warn("Token Assembler: could not find PrototypeTokenConfig class.");
    return;
  }

  new SheetCls({ document: protoToken, actor }).render({ force: true });
}

function taApplyPlayerTokenConfigFilter(root) {
  if (!root) return;

  root.classList.add("ta-player-token-config");

  // Keep only Identity and Appearance tabs for players
  const allowedTabs = new Set(["identity", "appearance"]);
  root.querySelectorAll("nav.sheet-tabs [data-tab]").forEach((tabBtn) => {
    const tabName = tabBtn.dataset.tab;
    if (!allowedTabs.has(tabName)) {
      tabBtn.style.setProperty("display", "none", "important");
    }
  });

  root.querySelectorAll(".tab[data-tab]").forEach((tabPanel) => {
    const tabName = tabPanel.dataset.tab;
    if (!allowedTabs.has(tabName)) {
      tabPanel.style.setProperty("display", "none", "important");
    }
  });

  // Allowlist of field names
  const allowedInputNames = new Set([
    "name",
    "displayName",
    "flags.token-target-voices.voiceFolder",
    "texture.src",
    "width",
    "height",
    "scale",
    "texture.tint",
    "lockRotation",
    "flags.wall-height.tokenHeight"
  ]);

  const allowedLabels = new Set([
    "Token Name",
    "Display Name",
    "Target Voice Set",
    "Image Path",
    "Dimensions",
    "Scale",
    "Tint Color",
    "Lock Artwork Rotation",
    "Token Height"
  ]);

  for (const tabName of allowedTabs) {
    const panel = root.querySelector(`.tab[data-tab="${tabName}"]`);
    if (!panel) continue;

    panel.querySelectorAll("fieldset").forEach((fs) => {
      fs.style.setProperty("display", "none", "important");
    });

    panel.querySelectorAll(":scope > .form-group").forEach((group) => {
      const hasAllowedControl = Array.from(
        group.querySelectorAll("[name]")
      ).some((el) => allowedInputNames.has(el.getAttribute("name")));

      const labelEl = group.querySelector(":scope > label");
      const rawLabel = labelEl?.childNodes?.[0]?.textContent?.trim() || labelEl?.textContent?.trim() || "";
      const hasAllowedLabel = allowedLabels.has(rawLabel);

      if (!hasAllowedControl && !hasAllowedLabel) {
        group.style.setProperty("display", "none", "important");
      }
    });

    const vehicleBtn = panel.querySelector(".meVO");
    if (vehicleBtn) vehicleBtn.style.setProperty("display", "none", "important");
  }

  root.querySelectorAll("fieldset").forEach((fs) => {
    const legendText = fs.querySelector("legend")?.textContent?.trim()?.toLowerCase() ?? "";
    const hasSwarmField = Boolean(fs.querySelector('[name^="flags.swarm."]'));
    if (legendText.includes("swarm") || hasSwarmField) {
      fs.style.setProperty("display", "none", "important");
    }
  });
}

function taFilterPlayerTokenConfig(app, html) {
  if (game.user.isGM) return;

  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  if (!root) return;

  taApplyPlayerTokenConfigFilter(root);
  requestAnimationFrame(() => taApplyPlayerTokenConfigFilter(root));
  setTimeout(() => taApplyPlayerTokenConfigFilter(root), 50);
}

async function taSyncAllowPlayersWithPermissions() {
  if (!game.user.isGM) return;
  if (!game.settings.get(TA_MODULE_ID, "allowPlayers")) return;

  const { hasBrowse } = taGetPlayerFilePermissionStatus();
  if (hasBrowse) return;

  taHandlingPlayerSettingPrompt = true;
  try {
    await game.settings.set(TA_MODULE_ID, "allowPlayers", false);
    ui.notifications.warn(
      "Token Assembler: disabled Allow Players to Assemble Tokens because Players lack File Browse permission."
    );
  } finally {
    taHandlingPlayerSettingPrompt = false;
  }
}

/*
 * Hooks
 */
 
Hooks.on("renderTokenConfig", taFilterPlayerTokenConfig);
Hooks.on("renderPrototypeTokenConfig", taFilterPlayerTokenConfig);

Hooks.on("getHeaderControlsPrototypeTokenConfig", (config, controls) => {
  const actor = config.document?.parent ?? config.actor;
  if (!taCanEditActor(actor)) return;

  controls.push({
    icon: "fa-solid fa-user-pen",
    label: "Assemble Token",
    action: "openTokenAssembler",
    onClick: () => new TokenAssemblerApp(actor).render({ force: true })
  });
});

Hooks.on("renderApplication", (app, html) => {
  const root = html instanceof HTMLElement ? html : html?.[0];
  const btn = root?.querySelector?.(".window-header .token-assembler-btn");
  if (btn) {
    btn.title = "Assemble Token";
    btn.setAttribute("aria-label", "Assemble Token");
  }
});

Hooks.once("ready", async () => {
  await taSyncAllowPlayersWithPermissions();
});

Hooks.on("getHeaderControlsActorSheetV2", (sheet, controls) => {
  const actor = sheet.document ?? sheet.actor;
  if (!taCanEditActor(actor)) return;

  controls.push({
    icon: "fa-solid fa-user-pen",
    label: "Assemble Token",
    action: "openTokenAssembler",
    onClick: () => new TokenAssemblerApp(actor).render({ force: true })
  });

  if (!game.user.isGM) {
    controls.push({
      icon: "fa-solid fa-circle-user",
      label: "Token Settings",
      action: "openTokenSettings",
      onClick: () => taOpenPrototypeTokenConfig(actor, sheet, sheet.element)
    });
  }
});

Hooks.on("getActorSheetHeaderButtons", (sheet, buttons) => {
  const actor = sheet.actor ?? sheet.document;
  if (!taCanEditActor(actor)) return;

  buttons.unshift({
    label: "",
    class: "token-assembler-btn",
    icon: "fas fa-user-pen",
    onclick: () => new TokenAssemblerApp(actor).render(true)
  });

  // Foundry already shows a native "Token" button for GMs; add an icon-only button for Players
  if (!game.user.isGM) {
    buttons.unshift({
      label: "",
      class: "token-assembler-token-cfg-btn",
      icon: "fas fa-circle-user",
      onclick: () => taOpenPrototypeTokenConfig(actor, sheet, sheet.element?.[0] ?? sheet.element)
    });
  }
});

Hooks.on("renderActorSheet", (sheet, html) => {
  const actor = sheet.actor ?? sheet.document;
  if (!taCanEditActor(actor)) return;

  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const asmBtn = root.querySelector(".window-header .token-assembler-btn");
  if (asmBtn) {
    asmBtn.title = "Assemble Token";
    asmBtn.setAttribute("aria-label", "Assemble Token");
    asmBtn.classList.add("ta-icon-only");

    if (!asmBtn.dataset.taBound) {
      asmBtn.dataset.taBound = "1";
      asmBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        new TokenAssemblerApp(actor).render(true);
      }, true);
    }
  }

  const cfgBtn = root.querySelector(".window-header .token-assembler-token-cfg-btn");
  if (cfgBtn) {
    cfgBtn.title = "Token Settings";
    cfgBtn.setAttribute("aria-label", "Token Settings");
    cfgBtn.classList.add("ta-icon-only");

    if (!cfgBtn.dataset.taBound) {
      cfgBtn.dataset.taBound = "1";
      cfgBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        taOpenPrototypeTokenConfig(actor, sheet, root);
      }, true);
    }
  }
});
