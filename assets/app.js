"use strict";

const NUM_QUESTIONS = 25;
const PASS_MARK = 18;
const TOTAL_SECONDS = 1800;
const LOW_TIME = 300;

const $ = (id) => document.getElementById(id);
const canMove = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;

let allQuestions = [];
let questions = []; // { data, code, text, correctIndex, chosen, status }
let current = 0;
let deadline = 0;
let timeLeft = TOTAL_SECONDS;
let timerId;

/* ---------- Dati ---------- */

function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const next = [i];
        for (let j = 1; j <= b.length; j++) {
            next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        row = next;
    }
    return row[b.length];
}

// In questions.json la risposta corretta della 52739 differisce di una lettera
// dall'opzione corrispondente: senza corrispondenza esatta si usa la più simile.
function findCorrectIndex(q) {
    const correct = q.correct.trim();
    const exact = q.answers.findIndex((a) => a.trim() === correct);
    if (exact !== -1) return exact;
    const distances = q.answers.map((a) => distance(a.trim(), correct));
    return distances.indexOf(Math.min(...distances));
}

function prepare(q) {
    // "A 01 - Testo" diventa targhetta "A 01" + testo
    const m = q.question.match(/^([A-Z]\s*\d+)\s*[-–]\s*(.+)$/s);
    return {
        data: q,
        code: m ? m[1] : "",
        text: m ? m[2] : q.question,
        correctIndex: findCorrectIndex(q),
        chosen: null,
        status: "unanswered",
    };
}

async function loadQuestions() {
    const button = $("start-btn");
    button.disabled = true;
    $("load-error").hidden = true;
    try {
        const response = await fetch("questions.json");
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        allQuestions = await response.json();
        $("home-text").textContent = `${NUM_QUESTIONS} domande estratte a caso su ${allQuestions.length}, ${TOTAL_SECONDS / 60} minuti di tempo. Per passare servono almeno ${PASS_MARK} risposte giuste.`;
    } catch (error) {
        console.error("Errore nel caricamento del JSON:", error);
        $("load-error").hidden = false;
    }
    button.disabled = false;
}

/* ---------- Strada e passaggi tra schermate ---------- */

function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#i-${name}`);
    svg.append(use);
    return svg;
}

function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
}

function moveCar(index, duration = 0.45) {
    gsap.to("#car-track", {
        xPercent: ((index + 0.5) / NUM_QUESTIONS) * 100,
        duration: canMove() ? duration : 0,
        ease: "power3.out",
        overwrite: true,
    });
}

function renderRoad() {
    [...$("dashes").children].forEach((dash, i) => {
        const status = questions[i] ? questions[i].status : "unanswered";
        dash.className = `dash ${status}${i === current ? " is-current" : ""}`;
    });
}

// La strada è sempre lo stesso elemento: cambia posto e altezza da una schermata all'altra.
function showView(view) {
    const road = $("road");
    gsap.killTweensOf(road);
    gsap.set(road, { clearProps: "all" });
    const before = road.getBoundingClientRect();

    document.body.dataset.view = view;
    for (const name of ["home", "quiz", "results"]) $(`view-${name}`).hidden = name !== view;
    scrollTo(0, 0);

    if (!canMove()) return;
    const after = road.getBoundingClientRect();
    gsap.fromTo(road,
        { y: before.top - after.top, height: before.height, marginBottom: after.height - before.height },
        { y: 0, height: after.height, marginBottom: 0, duration: 0.7, ease: "power3.inOut", clearProps: "all" });
    gsap.fromTo(`#view-${view}`, { opacity: 0 }, { opacity: 1, duration: 0.35, delay: 0.3, ease: "power2.out", clearProps: "opacity" });
}

/* ---------- Tempo ---------- */

const formatTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function tick() {
    timeLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    $("timer").textContent = formatTime(timeLeft);
    $("timer").classList.toggle("is-low", timeLeft <= LOW_TIME);
    if (timeLeft === 0) showResults();
}

/* ---------- Quiz ---------- */

function startQuiz() {
    if (!allQuestions.length) {
        loadQuestions();
        return;
    }
    questions = [...allQuestions].sort(() => 0.5 - Math.random()).slice(0, NUM_QUESTIONS).map(prepare);
    current = 0;
    showView("quiz");
    showQuestion(0, false);
    deadline = Date.now() + TOTAL_SECONDS * 1000;
    clearInterval(timerId);
    timerId = setInterval(tick, 250);
    tick();
}

function showQuestion(index, animate = true) {
    current = index;
    const q = questions[index];

    $("q-code").textContent = q.code;
    $("q-code").hidden = !q.code;
    $("q-count").textContent = `Domanda ${index + 1} di ${NUM_QUESTIONS}`;
    $("q-text").textContent = q.text;
    $("answers").replaceChildren(...q.data.answers.map((answer, i) => {
        const button = el("button", "answer", el("span", "mark", String(i + 1)), el("span", "", answer));
        button.type = "button";
        button.addEventListener("click", () => answerQuestion(i));
        return button;
    }));
    paintAnswer();
    renderRoad();
    moveCar(index);

    scrollTo(0, 0);
    $("q-text").focus({ preventScroll: true });
    if (animate && canMove()) {
        gsap.fromTo("#quiz-body", { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.2, ease: "power3.out", overwrite: true, clearProps: "all" });
    }
}

// Mostra l'esito della domanda corrente, se ha già una risposta.
function paintAnswer() {
    const q = questions[current];
    const done = q.chosen !== null;
    const feedback = $("feedback");

    if (done) {
        [...$("answers").children].forEach((button, i) => {
            button.setAttribute("aria-disabled", "true");
            const result = i === q.correctIndex ? "correct" : i === q.chosen ? "incorrect" : "";
            if (!result) return;
            button.classList.add(result);
            const mark = button.querySelector(".mark");
            mark.replaceChildren(icon(result === "correct" ? "check" : "cross"));
            mark.setAttribute("role", "img");
            mark.setAttribute("aria-label", result === "correct" ? "Risposta giusta" : "La tua risposta, sbagliata");
        });
    }
    const right = q.status === "correct";
    feedback.className = `feedback ${done ? (right ? "ok" : "no") : ""}`;
    feedback.textContent = !done ? "" : right ? "Risposta giusta." : `Risposta sbagliata. Quella giusta è la ${q.correctIndex + 1}.`;

    const last = questions.every((x) => x.status !== "unanswered");
    $("next-label").textContent = last ? "Vedi il risultato" : done ? "Avanti" : findNextUnanswered() === -1 ? "Termina" : "Salta";
    $("prev-btn").style.visibility = current === 0 ? "hidden" : "";
}

function answerQuestion(i) {
    const q = questions[current];
    if (q.chosen !== null) return;
    q.chosen = i;
    q.status = i === q.correctIndex ? "correct" : "incorrect";
    paintAnswer();
    renderRoad();
    $("next-btn").focus({ preventScroll: true });

    if (canMove()) {
        gsap.from("#answers .correct .mark", { scale: 0.7, duration: 0.3, ease: "back.out(2)" });
        if (q.status === "incorrect") {
            gsap.fromTo("#answers .incorrect", { x: -5 }, { x: 0, duration: 0.35, ease: "elastic.out(1, 0.35)", clearProps: "x" });
        }
    }
}

// Prima domanda senza risposta dopo quella corrente, ripartendo dall'inizio.
function findNextUnanswered() {
    for (let step = 1; step < NUM_QUESTIONS; step++) {
        const i = (current + step) % NUM_QUESTIONS;
        if (questions[i].status === "unanswered") return i;
    }
    return -1;
}

function nextQuestion() {
    const next = findNextUnanswered();
    if (next !== -1) showQuestion(next);
    else askToEnd();
}

function prevQuestion() {
    if (current > 0) showQuestion(current - 1);
}

function askToEnd() {
    const left = questions.filter((q) => q.status === "unanswered").length;
    if (left === 0) {
        showResults();
        return;
    }
    $("end-text").textContent = left === 1
        ? "Manca ancora 1 risposta: verrà contata come errore."
        : `Mancano ancora ${left} risposte: verranno contate come errori.`;
    $("end-dialog").showModal();
}

function openMap() {
    $("map").replaceChildren(...questions.map((q, i) => {
        const button = el("button", q.status, String(i + 1));
        button.type = "button";
        const state = { correct: "giusta", incorrect: "sbagliata", unanswered: "senza risposta" }[q.status];
        button.setAttribute("aria-label", `Domanda ${i + 1}, ${state}`);
        if (q.status !== "unanswered") button.append(icon(q.status === "correct" ? "check" : "cross"));
        if (i === current) button.setAttribute("aria-current", "true");
        button.addEventListener("click", () => {
            $("map-dialog").close();
            showQuestion(i);
        });
        return button;
    }));
    $("map-dialog").showModal();
}

/* ---------- Risultati ---------- */

function reviewLine(kind, title, text) {
    return el("div", `line ${kind}`, icon(kind === "ok" ? "check" : "cross"), el("p", "", el("b", "", title), text));
}

function showResults() {
    clearInterval(timerId);
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());

    const count = (status) => questions.filter((q) => q.status === status).length;
    const correct = count("correct");
    const passed = correct >= PASS_MARK;

    $("verdict").className = `sign ${passed ? "passed" : "failed"}`;
    $("verdict-title").textContent = passed ? "Promosso" : "Bocciato";
    $("verdict-text").textContent = `${timeLeft === 0 ? "Tempo scaduto. " : ""}Hai risposto bene a ${correct} ${correct === 1 ? "domanda" : "domande"} su ${NUM_QUESTIONS}. ` +
        (passed ? `Ne bastavano ${PASS_MARK}.` : `Ne servivano almeno ${PASS_MARK}.`);
    $("n-ok").textContent = correct;
    $("n-no").textContent = count("incorrect");
    $("n-skip").textContent = count("unanswered");
    $("n-time").textContent = formatTime(TOTAL_SECONDS - timeLeft);

    const wrong = questions.filter((q) => q.status !== "correct");
    $("review-title").textContent = wrong.length ? "Domande da ripassare" : "Nessun errore da ripassare";
    $("review").replaceChildren(...wrong.map((q) => el("li", "",
        el("div", "",
            el("p", "n", `Domanda ${questions.indexOf(q) + 1}${q.code ? `, codice ${q.code}` : ""}`),
            el("p", "q", q.text)),
        el("div", "pair",
            q.chosen === null
                ? reviewLine("no", "Nessuna risposta", "")
                : reviewLine("no", "La tua risposta", q.data.answers[q.chosen]),
            reviewLine("ok", "Risposta giusta", q.data.answers[q.correctIndex])))));

    renderRoad();
    showView("results");
    moveCar(NUM_QUESTIONS - 1, 1.4);
    $("verdict-title").focus({ preventScroll: true });
}

/* ---------- Tema ---------- */

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const other = theme === "dark" ? "chiaro" : "scuro";
    $("theme-icon").setAttribute("href", theme === "dark" ? "#i-sun" : "#i-moon");
    $("theme-btn").setAttribute("aria-label", `Passa al tema ${other}`);
    $("theme-btn").title = `Tema ${other}`;
    document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#14181c" : "#e9edf0";
}

function savedTheme() {
    try { return localStorage.getItem("theme"); } catch { return null; }
}

$("theme-btn").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(theme);
    try { localStorage.setItem("theme", theme); } catch { /* navigazione privata: vale solo per ora */ }
});

// Finché non si sceglie a mano, segue il dispositivo.
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!savedTheme()) applyTheme(e.matches ? "dark" : "light");
});
applyTheme(document.documentElement.dataset.theme);

/* ---------- Eventi ---------- */

$("start-btn").addEventListener("click", startQuiz);
$("restart-btn").addEventListener("click", startQuiz);
$("next-btn").addEventListener("click", nextQuestion);
$("prev-btn").addEventListener("click", prevQuestion);
$("end-btn").addEventListener("click", askToEnd);
$("map-btn").addEventListener("click", openMap);
$("confirm-end").addEventListener("click", showResults);
$("dashes").addEventListener("click", (e) => {
    const index = [...$("dashes").children].indexOf(e.target.closest(".dash"));
    if (document.body.dataset.view === "quiz" && index !== -1) showQuestion(index);
});
document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (e) => {
        if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
    });
});
document.addEventListener("keydown", (e) => {
    if (document.body.dataset.view !== "quiz" || document.querySelector("dialog[open]")) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (["1", "2", "3"].includes(e.key)) answerQuestion(Number(e.key) - 1);
    else if (e.key === "ArrowRight") nextQuestion();
    else if (e.key === "ArrowLeft") prevQuestion();
});

/* ---------- Avvio ---------- */

$("dashes").append(...Array.from({ length: NUM_QUESTIONS }, () => el("div", "dash unanswered")));
gsap.set("#car-track", { xPercent: 100 / NUM_QUESTIONS / 2 });
if (canMove()) gsap.from(".car", { x: -260, duration: 1.3, ease: "power3.out", clearProps: "transform" });
loadQuestions();
