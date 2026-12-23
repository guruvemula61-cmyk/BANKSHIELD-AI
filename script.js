
const BANK_DOMAINS = [
    { name: "State Bank of India", domain: "sbi.co.in" },
    { name: "HDFC Bank", domain: "hdfcbank.com" },
    { name: "ICICI Bank", domain: "icicibank.com" },
    { name: "Axis Bank", domain: "axisbank.com" },
    { name: "Punjab National Bank", domain: "pnbindia.in" },
    { name: "Bank of Baroda", domain: "bankofbaroda.in" },
    { name: "Canara Bank", domain: "canarabank.com" },
    { name: "Union Bank of India", domain: "unionbankofindia.co.in" }
];

// Normalize domain names
function normalizeDomain(domain) {
    return domain
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .split("/")[0]
        .split(":")[0]
        .replace(/\.$/, "");
}

// Calculate Levenshtein distance
function levenshtein(a, b) {
    const dp = Array.from(
        { length: a.length + 1 },
        () => Array(b.length + 1).fill(0)
    );

    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;

            dp[i][j] = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
        }
    }

    return dp[a.length][b.length];
}

// Similarity percentage
function similarityScore(a, b) {
    const distance = levenshtein(a, b);
    return Math.round(
        (1 - distance / Math.max(a.length, b.length)) * 100
    );
}

// Analyze domain
function analyzeDomain(input) {
    const domain = normalizeDomain(input);

    if (!/^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
        return {
            error: "Please enter a valid domain name."
        };
    }

    let highestMatch = 0;
    let matchedBank = null;

    BANK_DOMAINS.forEach(bank => {
        const score = similarityScore(domain, bank.domain);

        if (score > highestMatch) {
            highestMatch = score;
            matchedBank = bank;
        }
    });

    const exactMatch = BANK_DOMAINS.find(
        bank => domain === bank.domain
    );

    const suspiciousWords = [
        "login", "secure", "verify", "update",
        "account", "banking", "signin", "support"
    ];

    const hasSuspiciousWord = suspiciousWords.some(
        word => domain.split(".")[0].includes(word)
    );

    const hasExtraSubdomain =
        domain.split(".").length > 2;

    let risk = 10;

    if (highestMatch >= 85 && !exactMatch) {
        risk += 55;
    } else if (highestMatch >= 65 && !exactMatch) {
        risk += 35;
    } else if (highestMatch >= 45 && !exactMatch) {
        risk += 20;
    }

    if (hasSuspiciousWord && !exactMatch) risk += 15;
    if (hasExtraSubdomain && !exactMatch) risk += 10;

    risk = Math.min(risk, 100);

    let status;

    if (exactMatch) {
        status = "REFERENCE DOMAIN MATCH";
        risk = 0;
    } else if (risk >= 65) {
        status = "HIGH RISK";
    } else if (risk >= 35) {
        status = "MEDIUM RISK";
    } else {
        status = "LOW RISK";
    }

    return {
        domain,
        risk,
        status,
        similarity: highestMatch,
        matchedBank: matchedBank.name,
        matchedDomain: matchedBank.domain,
        exactMatch,
        hasSuspiciousWord,
        hasExtraSubdomain
    };
}

// Display result on website
function scanDomain() {
    const input = document.getElementById("domainInput").value.trim();
    const resultBox = document.getElementById("result");

    if (!input) {
        resultBox.innerHTML = "<p>Please enter a domain.</p>";
        return;
    }

    const result = analyzeDomain(input);

    if (result.error) {
        resultBox.innerHTML = `<p class="result-error">${result.error}</p>`;
        return;
    }

    const color =
        result.status === "HIGH RISK" ? "#ef4444" :
        result.status === "MEDIUM RISK" ? "#f59e0b" :
        "#22c55e";

    resultBox.innerHTML = `
        <div style="
            background:#111c2e;
            padding:25px;
            border:1px solid #334155;
            border-radius:12px;
        ">
            <h3 style="color:${color}">
                ${result.status}
            </h3>

            <h2 style="margin-top:15px">
                Risk Score: ${result.risk}/100
            </h2>

            <p style="margin-top:12px">
                Domain: ${result.domain}
            </p>

            <p>
                Closest reference: ${result.matchedDomain}
            </p>

            <p>
                Similarity: ${result.similarity}%
            </p>

            <p style="margin-top:15px;color:#94a3b8">
                ${result.exactMatch
                    ? "Exact match in the reference bank-domain list. This is not a guarantee of website safety."
                    : "Similarity-based screening only. Further verification is required."}
            </p>
        </div>
    `;
}
