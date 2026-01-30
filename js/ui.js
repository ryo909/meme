import { escapeHtml } from "./util.js";

export function createUI(els, callbacks) {
    const {
        hudWord, hudLevel, hudTurn,
        hudCringeFill, hudCringeText,
        hudTargetFill, hudTargetText,
        levelTabs, cardRow, logList,
        overlay, modalTitle, modalBody,
        btnRestart, btnNext,
        toast
    } = els;

    const {
        onPickCard, onPickLevel, onRestart, onNext
    } = callbacks;

    let selectedCardId = null;

    function setSelectedCard(id) {
        selectedCardId = id;
        [...cardRow.querySelectorAll(".card")].forEach(c => {
            c.classList.toggle("is-selected", c.dataset.id === id);
        });
    }

    function renderCards(cards) {
        cardRow.innerHTML = "";
        for (const c of cards) {
            const div = document.createElement("div");
            div.className = "card";
            div.dataset.id = c.id;
            div.innerHTML = `
        <div class="name">${escapeHtml(c.name)}</div>
        <div class="desc">${escapeHtml(c.desc)}</div>
      `.trim();
            div.addEventListener("click", () => {
                setSelectedCard(c.id);
                onPickCard?.(c.id);
            });
            cardRow.appendChild(div);
        }
        if (cards[0]) setSelectedCard(cards[0].id);
    }

    function wireTabs() {
        levelTabs.addEventListener("click", (e) => {
            const btn = e.target.closest(".tab");
            if (!btn) return;
            const id = btn.dataset.level;
            if (!id) return;
            [...levelTabs.querySelectorAll(".tab")].forEach(t => t.classList.toggle("is-active", t === btn));
            onPickLevel?.(id);
        });
    }

    function updateHUD(state, targetSpeakProb01) {
        hudWord.textContent = state.word;
        hudLevel.textContent = state.levelId;

        hudTurn.textContent = `Turn ${state.turn}/${state.bal.maxTurns}`;

        const cr = Math.max(0, Math.min(1, state.cringe / state.bal.cringeLoseAt));
        hudCringeFill.style.width = `${Math.floor(cr * 100)}%`;
        hudCringeText.textContent = `${Math.floor(state.cringe)}/${state.bal.cringeLoseAt}`;

        const tp = Math.max(0, Math.min(1, targetSpeakProb01 ?? 0));
        hudTargetFill.style.width = `${Math.floor(tp * 100)}%`;
        hudTargetText.textContent = `${Math.floor(tp * 100)}%`;
    }

    function renderLog(eventLog) {
        const items = eventLog.slice(-22).reverse();
        logList.innerHTML = "";
        for (const ev of items) {
            const div = document.createElement("div");
            div.className = "log-item";
            div.innerHTML = formatEvent(ev);
            logList.appendChild(div);
        }
    }

    function showModal(type, body) {
        modalTitle.textContent = type;
        modalBody.textContent = body;
        overlay.classList.remove("is-hidden");
    }

    function hideModal() {
        overlay.classList.add("is-hidden");
    }

    function showToast(message, kind = "") {
        toast.textContent = message;
        toast.className = `toast ${kind}`.trim();
        toast.classList.remove("is-hidden");
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => toast.classList.add("is-hidden"), 1200);
    }

    function wireModalButtons() {
        btnRestart.addEventListener("click", () => { hideModal(); onRestart?.(); });
        btnNext.addEventListener("click", () => { hideModal(); onNext?.(); });
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) hideModal();
        });
    }

    return {
        renderCards,
        wireTabs,
        updateHUD,
        renderLog,
        showModal,
        hideModal,
        showToast,
        wireModalButtons,
        getSelectedCardId: () => selectedCardId,
        setSelectedCard
    };
}

function formatEvent(ev) {
    const t = ev.turn;
    const p = ev.payload ?? {};
    const tag = (s) => `<div class="t">T${t} · ${escapeHtml(ev.type)}</div>`;

    switch (ev.type) {
        case "TURN_START":
            return `${tag("")}<div class="m">ターン開始</div>`;
        case "CARD_PLAYED":
            return `${tag("")}<div class="m"><b>${escapeHtml(p.cardName)}</b> → ${escapeHtml(p.targetLabel)}</div>`;
        case "INFECTION_ROLL":
            return `${tag("")}<div class="m">感染判定 ${p.success ? "✅" : "❌"} </div>`;
        case "NODE_INFECTED":
            return `${tag("")}<div class="m">感染：<b>${escapeHtml(p.nodeId)}</b>（heat ${p.heatAfter}）</div>`;
        case "SPEAK_ROLL":
            return `${tag("")}<div class="m">発話判定：${p.success ? "🗣️" : "…"}（${escapeHtml(p.nodeId)}）</div>`;
        case "NODE_SPOKEN":
            return `${tag("")}<div class="m"><b>${escapeHtml(p.nodeId)}</b> が言った！</div>`;
        case "SPREAD_ROLL":
            return `${tag("")}<div class="m">伝播：${p.success ? "➡️✅" : "➡️❌"} ${escapeHtml(p.fromId)}→${escapeHtml(p.toId)}</div>`;
        case "NODE_BECAME_IMMUNE":
            return `${tag("")}<div class="m">免疫化：${escapeHtml(p.nodeId)}（${p.duration}T）</div>`;
        case "NODE_IMMUNE_EXPIRED":
            return `${tag("")}<div class="m">免疫終了：${escapeHtml(p.nodeId)}</div>`;
        case "CRINGE_CHANGED":
            return `${tag("")}<div class="m">寒さ +${p.delta}（${escapeHtml(p.cause)}）</div>`;
        case "WIN":
            return `${tag("")}<div class="m"><b>WIN</b></div>`;
        case "LOSE":
            return `${tag("")}<div class="m"><b>LOSE</b>（${escapeHtml(p.reason)}）</div>`;
        default:
            return `${tag("")}<div class="m">${escapeHtml(ev.type)}</div>`;
    }
}
