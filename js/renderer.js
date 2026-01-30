import { weightClass } from "./util.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
}

export function createRenderer(svgEl, onNodeClick) {
    let nodeEls = new Map(); // id -> {g,circle,label}
    let layout = new Map();  // id -> {x,y}
    let fxLayer;

    function clear() {
        svgEl.innerHTML = "";
        nodeEls.clear();
        layout.clear();
    }

    function computeLayout(nodes) {
        // If pos exists => use it. Otherwise circle layout.
        const W = 1000, H = 700, pad = 90;
        const fixed = nodes.filter(n => n.pos && typeof n.pos.x === "number" && typeof n.pos.y === "number");
        const free = nodes.filter(n => !(n.pos && typeof n.pos.x === "number" && typeof n.pos.y === "number"));

        for (const n of fixed) {
            layout.set(n.id, {
                x: pad + n.pos.x * (W - pad * 2),
                y: pad + n.pos.y * (H - pad * 2),
            });
        }

        if (free.length) {
            const cx = W * 0.52, cy = H * 0.52;
            const r = Math.min(W, H) * 0.34;
            free.forEach((n, i) => {
                const t = (i / free.length) * Math.PI * 2;
                layout.set(n.id, {
                    x: cx + Math.cos(t) * r + (i % 2 ? 16 : -16),
                    y: cy + Math.sin(t) * r + (i % 3 ? 10 : -10),
                });
            });
        }
    }

    function drawEdges(edges) {
        for (const e of edges) {
            const a = layout.get(e.a), b = layout.get(e.b);
            if (!a || !b) continue;
            const line = el("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y });
            line.classList.add("edge", weightClass(e.weight));
            svgEl.appendChild(line);
        }
    }

    function drawNodes(nodes) {
        for (const n of nodes) {
            const p = layout.get(n.id);
            if (!p) continue;

            const g = el("g", { transform: `translate(${p.x},${p.y})` });
            g.classList.add("node");
            g.dataset.id = n.id;

            // role classes
            if (n.roleTag) g.classList.add(`role-${n.roleTag}`);

            const circle = el("circle", { cx: 0, cy: 0 });
            circle.classList.add("node-circle");

            const label = el("text", { x: 26, y: 0 });
            label.classList.add("node-label");
            label.textContent = n.label;

            g.appendChild(circle);
            g.appendChild(label);

            g.addEventListener("click", (ev) => {
                ev.preventDefault();
                pulse(g);
                onNodeClick?.(n.id);
            });

            svgEl.appendChild(g);
            nodeEls.set(n.id, { g, circle, label });
        }
    }

    function init(levelNodes, edges) {
        clear();
        computeLayout(levelNodes);
        drawEdges(edges);

        // fx layer on top
        fxLayer = el("g");
        svgEl.appendChild(fxLayer);

        drawNodes(levelNodes);
    }

    function setStateClasses(nodeRuntime) {
        const e = nodeEls.get(nodeRuntime.id);
        if (!e) return;
        const g = e.g;

        g.classList.toggle("is-clear", nodeRuntime.status === "clear");
        g.classList.toggle("is-infected", nodeRuntime.status === "infected");
        g.classList.toggle("is-spoken", nodeRuntime.status === "spoken");
        g.classList.toggle("is-immune", nodeRuntime.status === "immune");
    }

    function pulse(g) {
        g.classList.remove("pulse");
        // reflow
        void g.getBBox();
        g.classList.add("pulse");
        setTimeout(() => g.classList.remove("pulse"), 280);
    }

    function ripple(nodeId, kind = "") {
        const p = layout.get(nodeId);
        if (!p) return;
        const c = el("circle", { cx: p.x, cy: p.y, r: 14 });
        c.classList.add("ripple");
        if (kind) c.classList.add(kind);
        fxLayer.appendChild(c);

        // animate with requestAnimationFrame
        const start = performance.now();
        const dur = 520;
        const tick = (t) => {
            const k = Math.min(1, (t - start) / dur);
            c.setAttribute("r", String(14 + k * 48));
            c.style.opacity = String(0.65 * (1 - k));
            if (k < 1) requestAnimationFrame(tick);
            else c.remove();
        };
        requestAnimationFrame(tick);
    }

    function particle(fromId, toId) {
        const a = layout.get(fromId), b = layout.get(toId);
        if (!a || !b) return;
        const dot = el("circle", { cx: a.x, cy: a.y, r: 4 });
        dot.classList.add("particle");
        fxLayer.appendChild(dot);

        const start = performance.now();
        const dur = 420;
        const tick = (t) => {
            const k = Math.min(1, (t - start) / dur);
            const x = a.x + (b.x - a.x) * k;
            const y = a.y + (b.y - a.y) * k;
            dot.setAttribute("cx", String(x));
            dot.setAttribute("cy", String(y));
            if (k < 1) requestAnimationFrame(tick);
            else dot.remove();
        };
        requestAnimationFrame(tick);
    }

    function update(engineState, recentEvents = []) {
        for (const node of engineState.nodesById.values()) {
            setStateClasses(node);
        }

        // lightweight FX based on events
        for (const ev of recentEvents) {
            if (ev.type === "NODE_SPOKEN") ripple(ev.payload.nodeId, "spoken");
            if (ev.type === "NODE_BECAME_IMMUNE") ripple(ev.payload.nodeId, "immune");
            if (ev.type === "SPREAD_ROLL" && ev.payload.success) particle(ev.payload.fromId, ev.payload.toId);
        }
    }

    return { init, update };
}
