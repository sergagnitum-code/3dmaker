import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import opentype from "../vendor/opentype/opentype.module.js";

const COLORS = [
  { id: "white", name: "Білий", hex: "#f4f1ea" },
  { id: "black", name: "Чорний", hex: "#1a1d21" },
  { id: "red", name: "Червоний", hex: "#c62828" },
  { id: "pink", name: "Рожевий", hex: "#e58aa8" },
  { id: "blue", name: "Синій", hex: "#2f6fed" },
  { id: "yellow", name: "Жовтий", hex: "#f0c419" },
  { id: "green", name: "Зелений", hex: "#2e8b57" },
  { id: "gold", name: "Золотий", hex: "#d4a054" },
];

const SHAPES = [
  { id: "rounded", name: "Прямокутник" },
  { id: "heart", name: "Серце" },
  { id: "circle", name: "Коло" },
  { id: "text", name: "Лише напис" },
];

const state = {
  mode: "single",
  text: "Олена",
  text2: "Макс",
  line2: "",
  shape: "rounded",
  font: "cyrillic",
  base: "red",
  textColor: "white",
  qty: 1,
};

const FONTS = {
  cyrillic: "/3dmaker/fonts/DejaVuSans-Bold.ttf",
  latin: "/3dmaker/fonts/LiberationSans-Bold.ttf",
};

let font = null;
const fontCache = {};
let renderer, scene, camera, controls, modelGroup;
let statusEl;

function colorHex(id) {
  return COLORS.find((c) => c.id === id)?.hex || "#ffffff";
}

function colorName(id) {
  return COLORS.find((c) => c.id === id)?.name || id;
}

function shapeName(id) {
  return SHAPES.find((s) => s.id === id)?.name || id;
}

function priceFor(qty) {
  const n = Math.max(1, Number(qty) || 1);
  if (state.mode === "pair") return n * 180;
  return Math.floor(n / 2) * 200 + (n % 2) * 120;
}

function orderSummary() {
  const lines = [
    "Замовлення з конструктора 3Dmaker",
    `Режим: ${state.mode === "pair" ? "пара брелоків" : "один брелок"}`,
    `Напис: ${state.text || "—"}`,
  ];
  if (state.mode === "pair") lines.push(`Друге ім’я: ${state.text2 || "—"}`);
  if (state.line2.trim()) lines.push(`Другий рядок: ${state.line2.trim()}`);
  lines.push(
    `Форма: ${shapeName(state.shape)}`,
    `Шрифт: ${state.font === "latin" ? "латиниця" : "кирилиця"}`,
    `Колір основи: ${colorName(state.base)}`,
    `Колір напису: ${colorName(state.textColor)}`,
    `Кількість: ${state.qty}`,
    `Сума: ${priceFor(state.qty)} грн`,
    "Виготовлення 1–2 дні. Доставка Новою поштою за тарифами перевізника.",
  );
  return lines.join("\n");
}

function telegramUrl() {
  return `https://t.me/AgnitSet?text=${encodeURIComponent(orderSummary())}`;
}

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function heartShape(scale = 1) {
  const s = new THREE.Shape();
  const k = 0.085 * scale;
  s.moveTo(0, 18 * k);
  s.bezierCurveTo(0, 18 * k, -18 * k, 8 * k, -18 * k, -2 * k);
  s.bezierCurveTo(-18 * k, -14 * k, 0, -22 * k, 0, -30 * k);
  s.bezierCurveTo(0, -22 * k, 18 * k, -14 * k, 18 * k, -2 * k);
  s.bezierCurveTo(18 * k, 8 * k, 0, 18 * k, 0, 18 * k);
  return s;
}

function addHole(shape, x, y, r) {
  const hole = new THREE.Path();
  hole.absarc(x, y, r, 0, Math.PI * 2, false);
  shape.holes.push(hole);
}

function textShapes(text, size) {
  if (!font || !text) return [];
  const path = font.getPath(text, 0, 0, size);
  const shapePath = new THREE.ShapePath();
  for (const cmd of path.commands) {
    if (cmd.type === "M") shapePath.moveTo(cmd.x, -cmd.y);
    else if (cmd.type === "L") shapePath.lineTo(cmd.x, -cmd.y);
    else if (cmd.type === "Q") shapePath.quadraticCurveTo(cmd.x1, -cmd.y1, cmd.x, -cmd.y);
    else if (cmd.type === "C") shapePath.bezierCurveTo(cmd.x1, -cmd.y1, cmd.x2, -cmd.y2, cmd.x, -cmd.y);
    else if (cmd.type === "Z") shapePath.currentPath?.closePath();
  }
  return shapePath.toShapes(true);
}

function centerObject(obj) {
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  obj.position.x -= center.x;
  obj.position.y -= center.y;
}

function makeTextMesh(text, size, depth, color) {
  const shapes = textShapes(text, size);
  if (!shapes.length) return null;
  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 2,
    curveSegments: 8,
  });
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.08 }),
  );
  centerObject(mesh);
  return mesh;
}

function plateSize() {
  const label = `${state.text} ${state.line2}`.trim() || "Ім'я";
  const width = Math.min(78, Math.max(42, 16 + label.length * 4.6));
  return { w: width, h: state.line2.trim() ? 28 : 22 };
}

function buildModel() {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: colorHex(state.base),
    roughness: 0.5,
    metalness: 0.05,
  });
  const { w, h } = plateSize();
  const text = (state.text || "Ім'я").slice(0, 12);
  const line2 = state.line2.trim().slice(0, 12);

  if (state.shape !== "text") {
    let shape;
    let holeX = 0;
    let holeY = 0;
    if (state.shape === "circle") {
      shape = new THREE.Shape();
      shape.absarc(0, 0, 18, 0, Math.PI * 2, false);
      holeY = 13.2;
    } else if (state.shape === "heart") {
      shape = heartShape(1.15);
      holeY = 12.5;
    } else {
      shape = roundedRectShape(w, h, 4.2);
      holeX = -w / 2 + 5.2;
    }
    addHole(shape, holeX, holeY, 2.15);
    const plate = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false, curveSegments: 24 }),
      baseMat,
    );
    group.add(plate);

    const main = makeTextMesh(text, state.shape === "circle" ? 7.2 : 8.2, 1.5, colorHex(state.textColor));
    if (main) {
      main.position.z = 3.15;
      if (line2) main.position.y += 3.4;
      if (state.shape === "rounded") main.position.x += 2.2;
      group.add(main);
    }
    if (line2) {
      const sub = makeTextMesh(line2, 4.6, 1.2, colorHex(state.textColor));
      if (sub) {
        sub.position.z = 3.15;
        sub.position.y -= 4.2;
        if (state.shape === "rounded") sub.position.x += 2.2;
        group.add(sub);
      }
    }
  } else {
    const main = makeTextMesh(text, 12, 3.4, colorHex(state.textColor));
    if (main) group.add(main);
    if (line2) {
      const sub = makeTextMesh(line2, 6.5, 3.0, colorHex(state.textColor));
      if (sub) {
        sub.position.y -= 10;
        group.add(sub);
      }
    }
    const tab = new THREE.Shape();
    tab.absarc(0, 0, 5.2, 0, Math.PI * 2, false);
    addHole(tab, 0, 0, 2.15);
    const tabMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(tab, { depth: 3.2, bevelEnabled: false, curveSegments: 20 }),
      baseMat,
    );
    const box = new THREE.Box3().setFromObject(group);
    tabMesh.position.set(box.min.x - 3.4, (box.min.y + box.max.y) / 2, 0);
    group.add(tabMesh);
  }

  const wrap = new THREE.Group();
  wrap.add(group);
  centerObject(group);
  wrap.rotation.x = -0.35;
  return wrap;
}

function buildPairModel() {
  const wrap = new THREE.Group();
  const leftStateText = state.text;
  const rightText = state.text2 || "Ім'я";
  const left = buildSingleNamed(leftStateText);
  const right = buildSingleNamed(rightText);
  left.position.x = -24;
  right.position.x = 24;
  left.rotation.set(-0.35, 0, 0);
  right.rotation.set(-0.35, 0, 0);
  wrap.add(left);
  wrap.add(right);
  wrap.scale.setScalar(0.78);
  return wrap;
}

function buildSingleNamed(name) {
  const previous = state.text;
  state.text = name;
  const model = buildModel();
  state.text = previous;
  return model;
}

function refreshModel() {
  if (!scene) return;
  if (modelGroup) {
    scene.remove(modelGroup);
    modelGroup.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
  }
  modelGroup = state.mode === "pair" ? buildPairModel() : buildModel();
  scene.add(modelGroup);
  if (camera) {
    camera.position.set(0, state.mode === "pair" ? 8 : 8, state.mode === "pair" ? 96 : 62);
    controls?.update();
  }
}

function updateUi() {
  const price = priceFor(state.qty);
  document.getElementById("price-total").textContent = `${price} грн`;
  document.getElementById("price-note").textContent =
    state.mode === "pair"
      ? `${state.qty} пар. × 180 грн`
      : state.qty === 1
        ? "1 брелок — 120 грн"
        : `${state.qty} шт. за правилом: два — 200 грн`;
  const pairWrap = document.getElementById("pair-name-wrap");
  if (pairWrap) pairWrap.hidden = state.mode !== "pair";
  syncShareUrl();
  document.getElementById("order-summary").textContent = orderSummary();
  const tg = document.getElementById("btn-telegram");
  tg.href = telegramUrl();
  document.getElementById("btn-phone").href = "tel:+380932817573";
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

async function copySummary() {
  const text = orderSummary();
  try {
    await navigator.clipboard.writeText(text);
    setStatus("Текст замовлення скопійовано");
  } catch {
    setStatus("Скопіюйте текст замовлення нижче");
  }
}

function downloadStl() {
  if (!modelGroup) return;
  const exporter = new STLExporter();
  const data = exporter.parse(modelGroup, { binary: true });
  const blob = new Blob([data], { type: "model/stl" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `brelok-${(state.text || "name").replace(/\s+/g, "-")}.stl`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus("STL завантажено");
}

function canvasStats() {
  const canvas = renderer.domElement;
  const gl = renderer.getContext();
  const w = canvas.width;
  const h = canvas.height;
  const pixels = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let lit = 0;
  const colors = new Set();
  for (let i = 0; i < pixels.length; i += 16) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    if (r + g + b > 40) lit += 1;
    colors.add(`${r >> 4},${g >> 4},${b >> 4}`);
  }
  return { lit, unique: colors.size, width: w, height: h };
}

function bindUi() {
  const textInput = document.getElementById("field-text");
  const text2Input = document.getElementById("field-text2");
  const line2Input = document.getElementById("field-line2");
  const qtyInput = document.getElementById("field-qty");
  textInput.value = state.text;
  if (text2Input) text2Input.value = state.text2;
  line2Input.value = state.line2;
  qtyInput.value = String(state.qty);

  textInput.addEventListener("input", () => {
    state.text = textInput.value.slice(0, 12);
    textInput.value = state.text;
    refreshModel();
    updateUi();
  });
  text2Input?.addEventListener("input", () => {
    state.text2 = text2Input.value.slice(0, 12);
    text2Input.value = state.text2;
    refreshModel();
    updateUi();
  });
  line2Input.addEventListener("input", () => {
    state.line2 = line2Input.value.slice(0, 12);
    line2Input.value = state.line2;
    refreshModel();
    updateUi();
  });
  qtyInput.addEventListener("input", () => {
    state.qty = Math.min(20, Math.max(1, Number(qtyInput.value) || 1));
    qtyInput.value = String(state.qty);
    updateUi();
  });

  document.querySelectorAll("[data-shape]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.shape = btn.dataset.shape;
      document.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("active", b === btn));
      refreshModel();
      updateUi();
    });
  });
  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b === btn));
      refreshModel();
      updateUi();
    });
  });
  document.querySelectorAll("[data-font]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.font = btn.dataset.font;
      document.querySelectorAll("[data-font]").forEach((b) => b.classList.toggle("active", b === btn));
      await loadFont();
      refreshModel();
      updateUi();
    });
  });

  const paintSwatches = (rootId, key) => {
    const root = document.getElementById(rootId);
    COLORS.forEach((c) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch" + (state[key] === c.id ? " active" : "");
      btn.style.background = c.hex;
      btn.title = c.name;
      btn.setAttribute("aria-label", c.name);
      btn.addEventListener("click", () => {
        state[key] = c.id;
        root.querySelectorAll(".swatch").forEach((el) => el.classList.remove("active"));
        btn.classList.add("active");
        refreshModel();
        updateUi();
      });
      root.appendChild(btn);
    });
  };
  paintSwatches("base-colors", "base");
  paintSwatches("text-colors", "textColor");

  document.getElementById("btn-telegram").addEventListener("click", () => {
    copySummary();
  });
  document.getElementById("btn-viber").addEventListener("click", (e) => {
    e.preventDefault();
    copySummary();
    window.location.href = "viber://chat?number=%2B380932817573";
  });
  document.getElementById("btn-stl").addEventListener("click", downloadStl);
  document.getElementById("btn-share")?.addEventListener("click", async () => {
    const url = shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Посилання на дизайн скопійовано");
    } catch {
      setStatus(url);
    }
  });

  const menuBtn = document.querySelector(".menu-btn");
  const nav = document.getElementById("site-nav");
  menuBtn?.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

function initScene() {
  const canvas = document.getElementById("preview");
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0f1317, 1);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  camera.position.set(0, 8, 62);
  controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.4;
  controls.target.set(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xfff4e4, 0x1b222a, 1.05));
  const key = new THREE.DirectionalLight(0xffffff, 1.35);
  key.position.set(18, 24, 30);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xd4a054, 0.35);
  fill.position.set(-20, 8, 10);
  scene.add(fill);

  const resize = () => {
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 340;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  const tick = () => {
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  tick();
}

function shareUrl() {
  const url = new URL("/3dmaker/konstruktor/", window.location.origin);
  url.searchParams.set("mode", state.mode);
  url.searchParams.set("text", state.text);
  if (state.mode === "pair") url.searchParams.set("text2", state.text2);
  if (state.line2.trim()) url.searchParams.set("line2", state.line2.trim());
  url.searchParams.set("shape", state.shape);
  url.searchParams.set("font", state.font);
  url.searchParams.set("base", state.base);
  url.searchParams.set("textColor", state.textColor);
  url.searchParams.set("qty", String(state.qty));
  return url.toString();
}

function syncShareUrl() {
  if (!window.history?.replaceState) return;
  window.history.replaceState(null, "", shareUrl());
}

function readShareUrl() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  if (mode === "pair" || mode === "single") state.mode = mode;
  if (params.get("text")) state.text = params.get("text").slice(0, 12);
  if (params.get("text2")) state.text2 = params.get("text2").slice(0, 12);
  if (params.get("line2")) state.line2 = params.get("line2").slice(0, 12);
  const shape = params.get("shape");
  if (SHAPES.some((s) => s.id === shape)) state.shape = shape;
  const fontId = params.get("font");
  if (fontId === "latin" || fontId === "cyrillic") state.font = fontId;
  const base = params.get("base");
  if (COLORS.some((c) => c.id === base)) state.base = base;
  const textColor = params.get("textColor");
  if (COLORS.some((c) => c.id === textColor)) state.textColor = textColor;
  if (params.get("qty")) state.qty = Math.min(20, Math.max(1, Number(params.get("qty")) || 1));
}

async function loadFont() {
  const path = FONTS[state.font] || FONTS.cyrillic;
  if (fontCache[path]) {
    font = fontCache[path];
    return;
  }
  const res = await fetch(path);
  if (!res.ok) throw new Error("font");
  const buf = await res.arrayBuffer();
  font = opentype.parse(buf);
  fontCache[path] = font;
}

async function main() {
  statusEl = document.getElementById("preview-status");
  readShareUrl();
  bindUi();
  document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
  document.querySelectorAll("[data-font]").forEach((b) => b.classList.toggle("active", b.dataset.font === state.font));
  document.querySelectorAll("[data-shape]").forEach((b) => b.classList.toggle("active", b.dataset.shape === state.shape));
  initScene();
  updateUi();
  try {
    setStatus("Завантаження шрифту…");
    await loadFont();
    refreshModel();
    setStatus("Обертайте модель пальцем або мишею");
  } catch (err) {
    console.error(err);
    setStatus("Не вдалося завантажити шрифт для 3D-напису");
  }

  window.__konstruktor = {
    getState: () => ({ ...state }),
    getPrice: () => priceFor(state.qty),
    getShareUrl: shareUrl,
    setMode: (mode) => {
      state.mode = mode === "pair" ? "pair" : "single";
      document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
      refreshModel();
      updateUi();
    },
    setText2: (value) => {
      state.text2 = String(value).slice(0, 12);
      const input = document.getElementById("field-text2");
      if (input) input.value = state.text2;
      refreshModel();
      updateUi();
    },
    setFont: async (value) => {
      state.font = value === "latin" ? "latin" : "cyrillic";
      document.querySelectorAll("[data-font]").forEach((b) => b.classList.toggle("active", b.dataset.font === state.font));
      await loadFont();
      refreshModel();
      updateUi();
    },
    getOrderText: orderSummary,
    getTelegramUrl: telegramUrl,
    canvasStats,
    downloadStl,
    pauseRotate: () => {
      if (controls) controls.autoRotate = false;
    },
    setText: (value) => {
      state.text = String(value).slice(0, 12);
      document.getElementById("field-text").value = state.text;
      refreshModel();
      updateUi();
    },
    setQty: (value) => {
      state.qty = Math.min(20, Math.max(1, Number(value) || 1));
      document.getElementById("field-qty").value = String(state.qty);
      updateUi();
    },
  };
}

main();
