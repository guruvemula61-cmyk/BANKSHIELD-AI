
"use strict";

/* ==========================================
   BANKSHIELD AI
   Defensive Lookalike Domain Analysis
   ========================================== */

const COMMON_SUFFIXES = new Set([
    "co.in", "firm.in", "net.in", "org.in",
    "gen.in", "ind.in", "ac.in", "edu.in",
    "gov.in", "com.au", "co.uk", "org.uk",
    "ac.uk", "com.sg", "co.jp", "com.br"
]);

const SUSPICIOUS_WORDS = [
    "login", "secure", "security", "verify",
    "verification", "kyc", "update", "account",
    "banking", "support", "signin", "confirm",
    "customer", "wallet", "online"
];

const CONFUSABLES = {
    "0": "o",
    "1": "l",
    "3": "e",
    "4": "a",
    "5": "s",
    "7": "t",
    "@": "a"
};

let latestReport = [];


/* ==========================================
   BASIC HELPERS
   ========================================== */

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}


function normalizeDomain(input) {
    let value = String(input || "").trim().toLowerCase();

    if (!value) {
        throw new Error("Empty domain");
    }

    if (/\s/.test(value)) {
        throw new Error("Domain contains spaces");
    }

    if (!/^https?:\/\//i.test(value)) {
        value = "https://" + value;
    }

    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error("Unsupported URL protocol");
    }

    let hostname = url.hostname.toLowerCase();

    if (
        hostname.length > 253 ||
        hostname.startsWith(".") ||
        hostname.endsWith(".")
    ) {
        throw new Error("Invalid hostname");
    }

    if (!hostname.includes(".")) {
        throw new Error("Enter a complete domain name");
    }

    const labels = hostname.split(".");

    for (const label of labels) {
        if (
            !label ||
            label.length > 63 ||
            !/^[a-z0-9-]+$/.test(label) ||
            label.startsWith("-") ||
            label.endsWith("-")
        ) {
            throw new Error("Invalid domain format");
        }
    }

    return hostname;
}


function getBaseLabel(domain) {
    const parts = domain.split(".");

    if (parts.length < 2) {
        return domain;
    }

    const lastTwo = parts.slice(-2).join(".");

    if (COMMON_SUFFIXES.has(lastTwo) && parts.length >= 3) {
        return parts[parts.length - 3];
    }

    return parts[parts.length - 2];
}


function getRegisteredDomain(domain) {
    const parts = domain.split(".");

    if (parts.length < 2) return domain;

    const lastTwo = parts.slice(-2).join(".");

    if (COMMON_SUFFIXES.has(lastTwo) && parts.length >= 3) {
        return parts.slice(-3).join(".");
    }

    return parts.slice(-2).join(".");
}


function normalizeCharacters(value) {
    return value
        .split("")
        .map(char => CONFUSABLES[char] || char)
        .join("");
}


/* ==========================================
   EDIT DISTANCE
   ========================================== */

function levenshtein(a, b) {
    const rows = a.length + 1;
    const cols = b.length + 1;

    const dp = Array.from(
        { length: rows },
        () => Array(cols).fill(0)
    );

    for (let i = 0; i < rows; i++) {
        dp[i][0] = i;
    }

    for (let j = 0; j < cols; j++) {
        dp[0][j] = j;
    }

    for (let i = 1; i < rows; i++) {
        for (let j = 1; j < cols; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            dp[i][j] = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
        }
    }

    return dp[rows - 1][cols - 1];
}


function similarity(a, b) {
    if (a === b) return 100;

    const distance = levenshtein(a, b);
    const length = Math.max(a.length, b.length);

    if (!length) return 100;

    return Math.round((1 - distance / length) * 100);
}


function hasAdjacentSwap(a, b) {
    if (a.length !== b.length) return false;

    const differences = [];

    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) differences.push(i);
    }

    if (differences.length !== 2) return false;

    const [first, second] = differences;

    return (
        second === first + 1 &&
        a[first] === b[second] &&
        a[second] === b[first]
    );
}


/* ==========================================
   DOMAIN ANALYSIS
   ========================================== */

function analyzeDomain(candidateInput, officialDomains) {
    let candidate;

    try {
        candidate = normalizeDomain(candidateInput);
    } catch (error) {
        return {
            domain: candidateInput,
            score: 0,
            level: "INVALID",
            reasons: [error.message],
            valid: false
        };
    }

    let best = {
        score: 0,
        reasons: [],
        official: ""
    };

    for (const official of officialDomains) {

        let score = 0;
        const reasons = [];

        const candidateBase = getBaseLabel(candidate);
        const officialBase = getBaseLabel(official);

        const candidateRegistered = getRegisteredDomain(candidate);
        const officialRegistered = getRegisteredDomain(official);

        const candidateNormalized = normalizeCharacters(candidateBase);
        const officialNormalized = normalizeCharacters(officialBase);

        const distance = levenshtein(
            candidateNormalized,
            officialNormalized
        );

        const similarityScore = similarity(
            candidateNormalized,
            officialNormalized
        );

        const sameRegisteredDomain =
            candidateRegistered === officialRegistered;

        const exactHost = candidate === official;

        /* Exact reference match */

        if (exactHost) {
            score = 0;
            reasons.push(
                "Exact hostname match with the supplied reference list."
            );
        }

        /* Different hostname, but under reference domain */

        else if (candidate.endsWith("." + official)) {
            score = 10;
            reasons.push(
                "Hostname is a subdomain of a supplied reference domain."
            );
        }

        else {

            /* Similar bank name */

            if (
                candidateBase === officialBase ||
                candidateNormalized === officialNormalized
            ) {
                score = Math.max(score, 75);

                reasons.push(
                    "Bank name contains a character substitution pattern."
                );
            }

            else if (similarityScore >= 85) {
                score = Math.max(score, 65);

                reasons.push(
                    "Very high spelling similarity to the reference bank name."
                );
            }

            else if (similarityScore >= 70) {
                score = Math.max(score, 45);

                reasons.push(
                    "Noticeable spelling similarity to the reference bank name."
                );
            }

            /* Adjacent character swap */

            if (
                hasAdjacentSwap(candidateBase, officialBase)
            ) {
                score = Math.max(score, 70);

                reasons.push(
                    "Possible adjacent-character transposition detected."
                );
            }

            /* Extra words */

            const extraWords = SUSPICIOUS_WORDS.filter(word =>
                candidate.includes(word)
            );

            if (extraWords.length > 0) {
                score = Math.min(100, score + 15);

                reasons.push(
                    "Contains terms often used in imitation URLs: " +
                    extraWords.join(", ")
                );
            }

            /* Bank name in subdomain */

            if (
                candidate !== candidateRegistered &&
                candidate.includes(officialBase) &&
                candidateRegistered !== officialRegistered
            ) {
                score = Math.max(score, 85);

                reasons.push(
                    "Reference bank name appears in a subdomain, but the registered domain is different."
                );
            }

            /* Similar bank name under a different registered domain */

            if (
                similarityScore >= 70 &&
                !sameRegisteredDomain
            ) {
                score = Math.max(score, 65);

                reasons.push(
                    "Similar bank name appears under a different registered domain."
                );
            }

            /* Unusual suffix */

            const officialSuffix = official.split(".").slice(-1)[0];
            const candidateSuffix = candidateRegistered.split(".").slice(-1)[0];

            if (
                candidateSuffix !== officialSuffix &&
                similarityScore >= 70
            ) {
                score = Math.min(100, score + 10);

                reasons.push(
                    "Similar bank name uses a different domain ending."
                );
            }
        }

        score = Math.min(100, score);

        if (score > best.score) {
            best = {
                score,
                reasons,
                official
            };
        }
    }

    let level = "LOW";

    if (best.score >= 70) {
        level = "HIGH";
    } else if (best.score >= 40) {
        level = "MEDIUM";
    }

    if (best.reasons.length === 0) {
        best.reasons.push(
            "No strong lookalike pattern was detected against the supplied reference domains."
        );
    }

    return {
        domain: candidate,
        score: best.score,
        level,
        reasons: best.reasons,
        official: best.official,
        valid: true
    };
}


/* ==========================================
   SCANNER
   ========================================== */

function scanDomains() {

    const officialInput =
        document.getElementById("officialDomains").value;

    const suspiciousInput =
        document.getElementById("suspiciousDomains").value;

    const results = document.getElementById("results");

    const officialLines = officialInput
        .split(/[\n,]+/)
        .map(item => item.trim())
        .filter(Boolean);

    const suspiciousLines = suspiciousInput
        .split(/\n/)
        .map(item => item.trim())
        .filter(Boolean);

    if (!officialLines.length) {
        results.innerHTML =
            '<div class="empty-state">Please enter at least one reference domain.</div>';
        return;
    }

    if (!suspiciousLines.length) {
        results.innerHTML =
            '<div class="empty-state">Please enter suspicious domains to analyze.</div>';
        return;
    }

    const officialDomains = [];
    const invalidReferences = [];

    for (const item of officialLines) {
        try {
            officialDomains.push(normalizeDomain(item));
        } catch (error) {
            invalidReferences.push(item);
        }
    }

    if (!officialDomains.length) {
        results.innerHTML =
            '<div class="empty-state">No valid reference domains were provided.</div>';
        return;
    }

    const uniqueCandidates = [...new Set(suspiciousLines)];

    latestReport = uniqueCandidates.map(item =>
        analyzeDomain(item, officialDomains)
    );

    let html = `
        <div class="result-summary">
            <h3>Analysis Summary</h3>
            <p>
                ${latestReport.length} domain(s) analyzed against
                ${officialDomains.length} supplied reference domain(s).
            </p>
        </div>
    `;

    if (invalidReferences.length) {
        html += `
            <div class="result-card risk-medium">
                <h3>Invalid reference entries</h3>
                <p>${invalidReferences.map(escapeHTML).join(", ")}</p>
            </div>
        `;
    }

    latestReport.forEach(result => {

        const safeDomain = escapeHTML(result.domain);

        const cardClass = result.valid
            ? "risk-" + result.level.toLowerCase()
            : "risk-medium";

        const scoreLabel = result.valid
            ? result.score + "/100"
            : "N/A";

        const reasons = result.reasons
            .map(reason => `<li>${escapeHTML(reason)}</li>`)
            .join("");

        html += `
            <div class="result-card ${cardClass}">

                <div class="result-heading">
                    <h3>${safeDomain}</h3>
                    <span class="risk-score">${scoreLabel}</span>
                </div>

                <p>
                    ${result.valid
                        ? "Risk category: " + escapeHTML(result.level)
                        : "Invalid domain input"}
                </p>

                ${result.valid ? `
                    <div class="risk-bar">
                        <span style="width:${result.score}%"></span>
                    </div>
                ` : ""}

                <ul class="reason-list">
                    ${reasons}
                </ul>

                ${result.official ? `
                    <p>
                        Compared with:
                        ${escapeHTML(result.official)}
                    </p>
                ` : ""}

            </div>
        `;
    });

    html += `
        <div class="result-actions">
            <button onclick="copyReport()">Copy Report</button>
            <button onclick="sendToChecker()">Send to Checker</button>
        </div>

        <p class="watch-note">
            Scores are heuristic indicators, not proof of phishing.
            No live website or domain registration checks were performed.
        </p>
    `;

    results.innerHTML = html;
}


/* ==========================================
   COPY REPORT
   ========================================== */

async function copyReport() {

    if (!latestReport.length) return;

    let report = "BANKSHIELD AI - DOMAIN ANALYSIS\n";
    report += "================================\n\n";

    latestReport.forEach(item => {

        report += "Domain: " + item.domain + "\n";
        report += "Risk Score: " + item.score + "/100\n";
        report += "Risk Level: " + item.level + "\n";

        report += "Reasons:\n";

        item.reasons.forEach(reason => {
            report += "- " + reason + "\n";
        });

        report += "\n";
    });

    report +=
        "Note: Heuristic analysis only. Not proof of phishing or safety.";

    try {
        await navigator.clipboard.writeText(report);
        alert("Analysis report copied successfully!");
    } catch (error) {
        alert("Clipboard access unavailable. Please copy the report manually.");
    }
}


/* ==========================================
   WATCHLIST GENERATOR
   ========================================== */

function generateWatchlist() {

    const input = document.getElementById("watchDomain").value;
    const output = document.getElementById("watchResults");

    let domain;

    try {
        domain = normalizeDomain(input);
    } catch (error) {
        output.innerHTML = `
            <div class="empty-state">
                ${escapeHTML(error.message)}
            </div>
        `;
        return;
    }

    const base = getBaseLabel(domain);
    const suffix = domain.slice(base.length);

    const variants = new Set();

    /* Common character substitutions */

    const substitutions = {
        "a": ["4"],
        "e": ["3"],
        "i": ["1"],
        "o": ["0"],
        "s": ["5"],
        "l": ["1"]
    };

    for (let i = 0; i < base.length; i++) {

        const replacements = substitutions[base[i]] || [];

        replacements.forEach(replacement => {

            const changed =
                base.slice(0, i) +
                replacement +
                base.slice(i + 1);

            variants.add(changed + suffix);
        });
    }

    /* Adjacent character swaps */

    for (let i = 0; i < base.length - 1; i++) {

        if (base[i] === base[i + 1]) continue;

        const changed =
            base.slice(0, i) +
            base[i + 1] +
            base[i] +
            base.slice(i + 2);

        variants.add(changed + suffix);
    }

    /* Missing character variants */

    for (let i = 1; i < base.length - 1; i++) {

        const changed =
            base.slice(0, i) +
            base.slice(i + 1);

        if (changed.length >= 3) {
            variants.add(changed + suffix);
        }
    }

    variants.delete(domain);

    const list = [...variants].slice(0, 30);

    if (!list.length) {
        output.innerHTML = `
            <div class="empty-state">
                No variations could be generated.
            </div>
        `;
        return;
    }

    let html = `
        <div class="result-card">
            <h3>Generated Watchlist</h3>
            <p>
                ${list.length} possible variations generated.
                These are guesses, not confirmed registered domains.
            </p>
        </div>
    `;

    list.forEach(item => {
        html += `
            <div class="watch-item">
                ${escapeHTML(item)}
            </div>
        `;
    });

    html += `
        <div class="result-actions">
            <button onclick="sendToChecker()">
                Send to Checker
            </button>
        </div>
    `;

    output.innerHTML = html;

    window.generatedWatchlist = list;
}


/* ==========================================
   SEND WATCHLIST TO SCANNER
   ========================================== */

function sendToChecker() {

    const list = window.generatedWatchlist || [];

    if (!list.length) {
        alert("Generate a watchlist first.");
        return;
    }

    document.getElementById("suspiciousDomains").value =
        list.join("\n");

    document.getElementById("scanner").scrollIntoView({
        behavior: "smooth"
    });
}


/* ==========================================
   INITIALIZATION
   ========================================== */

document.addEventListener("DOMContentLoaded", () => {

    console.log(
        "BANKSHIELD AI initialized successfully."
    );

});
