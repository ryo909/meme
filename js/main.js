import { createEngine } from "./engine.js";
import { createRenderer } from "./renderer.js";
import { createUI } from "./ui.js";

const LEVEL_IDS = ["L1", "L2", "L3"];

async function fetchJson(path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error(`Fetch failed: ${path} (${r.status})`);
    return await r.json();
}

function $(id) { return document.getElementById(id); }

async function boot() {
    const [gameConfig, cards] = await Promise.all([
        fetchJson("./data/gameConfig.json"),
        fetchJson("./data/cards.json")
    ]);

    const levels = await Promise.all(
        LEVEL_IDS.map(id => fetchJson(`./data/levels/${id}.json`))
    );

    // UI handles
    const ui = createUI({
        hudWord: $("hudWord"),
        hudLevel: $("hudLevel"),
        hudTurn: $("hudTurn"),
        hudCringeFill: $("hudCringeFill"),
        hudCringeText: $("hudCringeText"),
        hudTargetFill: $("hudTargetFill"),
        hudTargetText: $("hudTargetText"),

        levelTabs: $("levelTabs"),
        cardRow: $("cardRow"),
        logList: $("logList"),

        overlay: $("overlay"),
        modalTitle: $("modalTitle"),
        modalBody: $("modalBody"),
        btnRestart: $("btnRestart"),
        btnNext: $("btnNext"),

        toast: $("toast")
    }, {
        onPickCard: () => { /* no-op; state read at click */ },
        onPickLevel: (levelId) => startLevel(levelId),
        onRestart: () => restartLevel(),
        onNext: () => goNextLevel()
    });

    ui.renderCards(cards);
    ui.wireTabs();
    ui.wireModalButtons();

    // renderer
    const svgEl = $("mapSvg");

    let currentLevelId = "L1";
    let engine = null;
    let renderer = null;

    function getLevel(id) {
        const lv = levels.find(l => l.id === id);
        if (!lv) throw new Error("level not found: " + id);
        return lv;
    }

    function getNextLevelId() {
        const i = LEVEL_IDS.indexOf(currentLevelId);
        return LEVEL_IDS[i + 1] ?? null;
    }

    function startLevel(levelId) {
        currentLevelId = levelId;
        const level = getLevel(levelId);

        engine = createEngine(gameConfig, cards, level);

        // renderer (re-init)
        renderer = createRenderer(svgEl, (nodeId) => {
            onNodeClicked(nodeId);
        });
        renderer.init(level.nodes, level.edges);

        // initial draw
        const st = engine.state;
        renderer.update(st, []);
        drawAll();
        ui.showToast(`Start ${levelId}: ${level.name}`, "ok");
    }

    function restartLevel() {
        // simplest: re-create engine with same level
        startLevel(currentLevelId);
    }

    function goNextLevel() {
        const next = getNextLevelId();
        if (!next) {
            ui.showToast("これが最終レベルです", "ok");
            return;
        }
        // update tab highlight
        const btn = document.querySelector(`.tab[data-level="${next}"]`);
        if (btn) {
            document.querySelectorAll(".tab").forEach(t => t.classList.remove("is-active"));
            btn.classList.add("is-active");
        }
        startLevel(next);
    }

    function onNodeClicked(nodeId) {
        if (!engine) return;
        if (engine.state.isOver) return;

        const cardId = ui.getSelectedCardId();
        if (!cardId) return;

        const beforeLen = engine.state.eventLog.length;
        engine.stepTurn(cardId, nodeId);
        const recent = engine.state.eventLog.slice(beforeLen);

        renderer.update(engine.state, recent);
        drawAll();

        // quick feedback
        const last = recent.find(e => e.type === "INFECTION_ROLL");
        if (last) ui.showToast(last.payload.success ? "感染✅" : "感染❌", last.payload.success ? "ok" : "bad");

        if (engine.state.isOver) {
            const r = engine.state.result;
            if (r?.type === "WIN") {
                ui.showModal("WIN", `ターゲットに言わせた！ (Turn ${engine.state.turn})`);
            } else {
                ui.showModal("LOSE", `失敗… (${r?.reason})`);
            }
            // next button enabled/disabled
            $("btnNext").disabled = !getNextLevelId();
        }
    }

    function drawAll() {
        const st = engine.state;
        const pTarget = engine.estimateSpeakProb(st.targetId, ui.getSelectedCardId(), false);
        ui.updateHUD(st, pTarget);
        ui.renderLog(st.eventLog);
    }

    startLevel(currentLevelId);
}

boot().catch(err => {
    console.error(err);
    alert("起動エラー: " + err.message);
});
