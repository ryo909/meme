import { clamp01 } from "./util.js";
import { RNG } from "./rng.js";

/**
 * Engine is DOM-independent.
 * State is updated by stepTurn(cardId, nodeId).
 */
export function createEngine(gameConfig, cards, level) {
    const defaults = gameConfig.defaults ?? {};
    const overrides = level.overrides ?? {};

    const BAL = {
        maxTurns: overrides.maxTurns ?? defaults.maxTurns ?? 12,
        cringeLoseAt: overrides.cringeLoseAt ?? defaults.cringeLoseAt ?? 100,
        immunityDuration: overrides.immunityDuration ?? defaults.immunityDuration ?? 3,

        heatDecayPerTurn: overrides.heatDecayPerTurn ?? 8,
        spreadHeatGain: overrides.spreadHeatGain ?? 10,
        heatToSpeakBonus: overrides.heatToSpeakBonus ?? 0.20,
        targetSpeakPenalty: overrides.targetSpeakPenalty ?? 0.8,

        cringeImmuneChanceDiv: overrides.cringeImmuneChanceDiv ?? 200,
        extraCringeConsecutiveDM: overrides.extraCringeConsecutiveDM ?? 3,
    };

    const seed = overrides.rngSeed ?? defaults.rngSeed ?? 12345;
    const rng = new RNG(seed);

    // runtime nodes
    const nodesById = new Map();
    for (const n of level.nodes) {
        nodesById.set(n.id, {
            ...n,
            status: "clear",      // clear|infected|spoken|immune
            heat: 0,
            immuneLeft: 0,
            spreadBuff: 0,
            spreadBuffLeft: 0,
            lastTargetedTurn: -999,
            lastTargetedCard: null
        });
    }

    // adjacency
    const adj = new Map();
    const edges = level.edges.map(e => ({ ...e }));
    for (const e of edges) {
        if (!adj.has(e.a)) adj.set(e.a, []);
        if (!adj.has(e.b)) adj.set(e.b, []);
        adj.get(e.a).push({ to: e.b, weight: e.weight });
        adj.get(e.b).push({ to: e.a, weight: e.weight });
    }

    const cardsById = new Map(cards.map(c => [c.id, c]));

    const state = {
        word: gameConfig.word,
        bal: BAL,
        ui: gameConfig.ui ?? { showProbabilities: false, showTargetSpeakMeter: true },

        levelId: level.id,
        levelName: level.name,
        targetId: level.targetId,

        turn: 0,
        cringe: 0,

        nodesById,
        edges,
        adj,

        rng,
        eventLog: [],

        isOver: false,
        result: null // {type:"WIN"|"LOSE", reason?}
    };

    function push(type, payload) {
        state.eventLog.push({ turn: state.turn, type, payload });
    }

    function getNode(id) {
        const n = state.nodesById.get(id);
        if (!n) throw new Error(`Unknown node id: ${id}`);
        return n;
    }

    function estimateSpeakProb(nodeId, targetedCardId = null, targetedThisTurn = false) {
        const node = getNode(nodeId);
        let p = clamp01(node.speakBase + (node.heat / 100) * state.bal.heatToSpeakBonus);

        if (node.id === state.targetId) {
            p = clamp01(p * state.bal.targetSpeakPenalty);
        }

        if (targetedThisTurn && targetedCardId && node.status === "infected") {
            const card = cardsById.get(targetedCardId);
            if (card) p = clamp01(p + (card.effects?.speakAddIfInfected ?? 0));
        }
        return p;
    }

    function makeImmune(node, duration) {
        node.status = "immune";
        node.immuneLeft = duration;
        push("NODE_BECAME_IMMUNE", { nodeId: node.id, duration });
    }

    function applyCringe(delta, cause) {
        if (!delta) return;
        state.cringe += delta;
        push("CRINGE_CHANGED", { delta, cringeAfter: state.cringe, cause });
    }

    function stepTurn(cardId, targetId) {
        if (state.isOver) return state;

        const card = cardsById.get(cardId);
        if (!card) throw new Error(`Unknown card: ${cardId}`);
        const target = getNode(targetId);

        // Start
        state.turn += 1;
        push("TURN_START", { turn: state.turn, cringe: state.cringe, maxTurns: state.bal.maxTurns });
        push("CARD_PLAYED", { cardId, cardName: card.name, targetId, targetLabel: target.label });

        // cringe on use
        applyCringe((card.effects?.cringeOnUse ?? 0) * (card.effects?.cringeMultiplier ?? 1), "card_use");

        // Infection
        let infectSuccess = false;
        if (target.status === "immune") {
            push("INFECTION_ROLL", { targetId, p: 0, success: false, reason: "immune" });
        } else {
            const pInfect = clamp01((target.infectChance + (card.effects?.infectAdd ?? 0)) * (1 - target.resist));
            infectSuccess = rng.roll(pInfect);
            push("INFECTION_ROLL", { targetId, p: pInfect, success: infectSuccess, reason: "rolled" });

            if (infectSuccess) {
                if (target.status === "clear") target.status = "infected";
                target.heat = Math.min(100, target.heat + (card.effects?.heatAdd ?? 0));
                push("NODE_INFECTED", { nodeId: target.id, heatAfter: target.heat });

                // spread buff
                const sb = card.effects?.spreadBuff ?? 0;
                const sbTurns = card.effects?.spreadBuffTurns ?? 0;
                if (sb > 0 && sbTurns > 0) {
                    target.spreadBuff = Math.max(target.spreadBuff, sb);
                    target.spreadBuffLeft = Math.max(target.spreadBuffLeft, sbTurns);
                }
            }
        }

        // miss penalties
        if (!infectSuccess) {
            applyCringe((card.effects?.cringeOnMiss ?? 0) * (card.effects?.cringeMultiplier ?? 1), "infection_miss");

            // consecutive DM cringe (simple)
            if (cardId === "dm_straight") {
                const wasRecent = (target.lastTargetedCard === "dm_straight") && (target.lastTargetedTurn === state.turn - 1);
                if (wasRecent) applyCringe(state.bal.extraCringeConsecutiveDM, "consecutive_dm");
            }
        }

        // record targeting
        target.lastTargetedTurn = state.turn;
        target.lastTargetedCard = cardId;

        // Speak check for infected nodes
        const spokenThisTurn = [];
        for (const node of state.nodesById.values()) {
            if (node.status !== "infected") continue;

            const isTargeted = node.id === targetId;
            const pSpeak = estimateSpeakProb(node.id, cardId, isTargeted);
            const ok = rng.roll(pSpeak);
            push("SPEAK_ROLL", { nodeId: node.id, p: pSpeak, success: ok });

            if (ok) {
                node.status = "spoken";
                spokenThisTurn.push(node.id);
                push("NODE_SPOKEN", { nodeId: node.id });
            }
        }

        // Natural spread from spoken nodes
        for (const speakerId of spokenThisTurn) {
            const speaker = getNode(speakerId);
            const neigh = state.adj.get(speakerId) ?? [];
            const effectiveSpread = clamp01(speaker.spreadPower + speaker.spreadBuff);

            for (const { to, weight } of neigh) {
                const tgt = getNode(to);
                if (tgt.status === "immune") continue;
                if (tgt.status === "spoken") continue;

                const p = clamp01(effectiveSpread * weight * (1 - tgt.resist));
                const ok = rng.roll(p);
                push("SPREAD_ROLL", { fromId: speakerId, toId: to, edgeWeight: weight, p, success: ok });

                if (ok) {
                    if (tgt.status === "clear") tgt.status = "infected";
                    tgt.heat = Math.min(100, tgt.heat + state.bal.spreadHeatGain);
                    push("NODE_INFECTED", { nodeId: tgt.id, heatAfter: tgt.heat });
                }
            }
        }

        // Decay & durations
        for (const node of state.nodesById.values()) {
            if (node.status === "immune") {
                node.immuneLeft -= 1;
                if (node.immuneLeft <= 0) {
                    node.status = "clear";
                    node.immuneLeft = 0;
                    push("NODE_IMMUNE_EXPIRED", { nodeId: node.id });
                }
            }

            if (node.spreadBuffLeft > 0) {
                node.spreadBuffLeft -= 1;
                if (node.spreadBuffLeft <= 0) {
                    node.spreadBuffLeft = 0;
                    node.spreadBuff = 0;
                }
            }

            if (node.status === "infected" || node.status === "spoken") {
                node.heat = Math.max(0, node.heat - state.bal.heatDecayPerTurn);
            }
        }

        // Cringe -> immunity chance for clear nodes
        for (const node of state.nodesById.values()) {
            if (node.status !== "clear") continue;
            const pImmune = clamp01(state.cringe / state.bal.cringeImmuneChanceDiv);
            if (rng.roll(pImmune)) {
                makeImmune(node, state.bal.immunityDuration);
            }
        }

        // Win/Lose
        const targetNow = getNode(state.targetId);
        if (targetNow.status === "spoken") {
            state.isOver = true;
            state.result = { type: "WIN" };
            push("WIN", { turn: state.turn });
            return state;
        }

        if (state.turn >= state.bal.maxTurns) {
            state.isOver = true;
            state.result = { type: "LOSE", reason: "turn_limit" };
            push("LOSE", { turn: state.turn, reason: "turn_limit" });
            return state;
        }

        if (state.cringe >= state.bal.cringeLoseAt) {
            state.isOver = true;
            state.result = { type: "LOSE", reason: "cringe" };
            push("LOSE", { turn: state.turn, reason: "cringe" });
            return state;
        }

        return state;
    }

    return {
        state,
        cardsById,
        stepTurn,
        estimateSpeakProb,
        setShowProbabilities(v) { state.ui.showProbabilities = !!v; }
    };
}
