
const MAX_INPUT_LENGTH = 600;

export const BUDGET_FIELDS = Object.freeze([
    'planningMonths',
    'monthlyLivingExpenses',
    'additionalExpenses',
    'personalBudget',
    'hypotheticalScholarship',
    'hypotheticalLoan'
]);

const NUMBER_WORDS = Object.freeze({
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12
});

const AMOUNT = String.raw`(?:rm\s*|myr\s*)?([+-]?\s*(?:\d[\d, ]*(?:\.\d+)?|\.\d+)\s*[km]?)`;

const CONNECTOR = String.raw`\s*(?:(?:is|are|of|to|at|as|will be|would be|=)\s*)?`;

const HYPOTHETICAL =
    /\b(?:assume|assuming|suppose|hypothetical|what if|if i receive|if i get|if i borrow|if i obtain)\b/i;

const BUDGET_INTENT =
    /\b(?:budget|budgeting|afford|affordable|affordability|living expenses|living costs|cost of living|funding shortfall|financial planning|study expenditure|study budget|total cost of studying)\b/i;

const FUNDING_INFORMATION =
    /\b(?:eligib\w*|qualif\w*|requirements?|deadlines?|apply|application|available|offered|criteria|conditions|repayment|interest rate)\b/i;

function normalizeText(value) {
    return value
        .normalize('NFKC')
        .replace(/[’‘]/g, "'")
        .replace(/[−–—]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

// Converts supported monetary expressions into exact
// decimal strings without floating-point arithmetic.
export function normalizeBudgetMoney(value) {
    if (typeof value !== 'string') return null;

    const input = normalizeText(value)
        .replace(/^(?:rm|myr)\s*/, '')
        .trim();

    const match = input.match(
        /^(\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)(?:\.(\d{1,2}))?\s*([km])?$/
    );

    if (!match) return null;

    const whole = match[1].replace(/[, ]/g, '');
    const fraction = (match[2] || '').padEnd(2, '0');

    if (whole.length > 12) return null;

    const multiplier =
        match[3] === 'k' ? 1000n :
            match[3] === 'm' ? 1000000n :
                1n;

    const cents =
        (BigInt(whole) * 100n + BigInt(fraction)) *
        multiplier;
    if (cents > 99999999999999n) return null;

    return (
        (cents / 100n).toString() +
        '.' +
        (cents % 100n).toString().padStart(2, '0')
    );
}

function result(intent = null) {
    return {
        intent,
        entities: {},
        issues: [],
        missing: [...BUDGET_FIELDS],
        requiresConfirmation: false
    };
}

function addIssue(output, field, code) {
    if (!output.issues.some(issue =>
        issue.field === field && issue.code === code
    )) {
        output.issues.push({ field, code });
    }

    if (field) delete output.entities[field];
}

function addEntity(output, field, value) {
    if (output.issues.some(issue => issue.field === field)) {
        return;
    }

    if (value === null) {
        addIssue(output, field, 'invalid_value');
        return;
    }

    if (
        Object.hasOwn(output.entities, field) &&
        output.entities[field] !== value
    ) {
        addIssue(output, field, 'conflicting_values');
        return;
    }

    output.entities[field] = value;
}

function collectMoney(output, field, text, patterns) {
    for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) {
            if (/^\s*(?:or|to|[-/])\s*(?:rm\s*|myr\s*)?\d/i.test(text.slice(match.index + match[0].length))) { addIssue(output, field, 'conflicting_values'); continue; }
            addEntity(
                output,
                field,
                normalizeBudgetMoney(match[1])
            );
        }
    }
}

function moneyAfter(label) {
    return new RegExp(
        String.raw`\b(?:${label})\b${CONNECTOR}${AMOUNT}(?![\d.,]|\w)`,
        'gi'
    );
}

function moneyBefore(label) {
    return new RegExp(
        String.raw`(?<![\w.,+\-])${AMOUNT}\s*(?:for\s+)?(?:${label})\b`,
        'gi'
    );
}

function collectDuration(output, text) {
    const duration =
        /(?<![\w.+-])([+-]?\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(years?|yrs?|months?|mos?)\b/gi;

    for (const match of text.matchAll(duration)) {
        const quantity =
            NUMBER_WORDS[match[1]] ?? Number(match[1]);

        const months = /^y/.test(match[2])
            ? quantity * 12
            : quantity;

        if (
            !Number.isInteger(months) ||
            months <= 0 ||
            months > 240
        ) {
            addIssue(
                output,
                'planningMonths',
                'invalid_duration'
            );
            continue;
        }

        addEntity(output, 'planningMonths', months);
    }
}


function collectExplicitZeroes(output, text) {
    // Preserve explicit removal of funding assumptions.
    if (/\b(?:remove|clear)\s+(?:my |the )?scholarship(?: assumption)?\b/.test(text)) {
        addEntity(output, 'hypotheticalScholarship', '0.00');
    }

    if (/\b(?:remove|clear)\s+(?:my |the )?(?:ptptn )?loan(?: assumption)?\b/.test(text)) {
        addEntity(output, 'hypotheticalLoan', '0.00');
    }

    // Recognize only explicitly supported financial categories.
    const category = String.raw`(?:(?:additional|extra|other)\s+(?:expenses|costs)|scholarships?|(?:ptptn\s+)?loans?)`;

    const separator = String.raw`(?:\s*,\s*(?:(?:and|or|nor)\s+)?|\s+(?:and|or|nor)\s+)`;

    // A shared negation can apply to multiple coordinated categories.
    const zeroList = new RegExp(
        String.raw`\b(?:no|without|zero)\s+(?:any\s+)?${category}\b(?:${separator}(?:(?:no|without|zero)\s+)?(?:any\s+)?${category}\b)*`,
        'gi'
    );

    const categoryMatcher = new RegExp(
        String.raw`\b${category}\b`,
        'gi'
    );

    for (const match of text.matchAll(zeroList)) {
        for (const item of match[0].matchAll(categoryMatcher)) {
            const label = item[0];

            if (/^(?:additional|extra|other)\b/.test(label)) {
                addEntity(output, 'additionalExpenses', '0.00');
            } else if (/^scholarships?$/.test(label)) {
                addEntity(output, 'hypotheticalScholarship', '0.00');
            } else if (/^(?:ptptn\s+)?loans?$/.test(label)) {
                addEntity(output, 'hypotheticalLoan', '0.00');
            }
        }
    }
}

function collectFunding(output, text) {
    // A funding amount is not automatically a hypothetical
    // scholarship or loan. Require explicit scenario language.
    if (!HYPOTHETICAL.test(text)) return;
    for (const clause of text.split(/;|[!?]|\.(?!\d)|\band\b(?=\s*(?:my|i |assume|suppose|what if))/i)) {
        if (!HYPOTHETICAL.test(clause)) continue;
        if (/\b(?:do not|don't|not|never)\s+(?:assume|assuming|receive|borrow)/.test(clause)) {
            for (const [word, field] of [['scholarship', 'hypotheticalScholarship'], ['loan', 'hypotheticalLoan'], ['borrow', 'hypotheticalLoan']]) if (clause.includes(word)) addIssue(output, field, 'negated_assumption'); continue;
        }
        if (/\d\s*%/.test(clause) && /scholarship/.test(clause)) { addIssue(output, 'hypotheticalScholarship', 'percentage_basis_required'); continue; }
        if (/repay|repayment|interest/.test(clause)) { addIssue(output, 'hypotheticalLoan', 'repayment_not_funding'); continue; }

        collectMoney(
            output,
            'hypotheticalScholarship',
            clause,
            [
                moneyAfter('(?:hypothetical\\s+)?scholarships?'),
                moneyBefore('scholarships?'),
                new RegExp(
                    String.raw`\b(?:receive|get|obtain)\s+${AMOUNT}\s+(?:in\s+)?scholarships?\b`,
                    'gi'
                )
            ]
        );

        collectMoney(
            output,
            'hypotheticalLoan',
            clause,
            [
                moneyAfter('(?:ptptn\\s+)?loans?'),
                moneyBefore('(?:ptptn\\s+)?loans?'),
                new RegExp(
                    String.raw`\bborrow\s+${AMOUNT}(?![\d.,]|\w)`,
                    'gi'
                )
            ]
        );
    }
}

function collectExpenses(output, text) {
    text = text.split(/;|[!?]|\.(?!\d)/).filter(clause => !/\b(?:repay\w*|loan repayment|interest rate)\b/.test(clause)).join(';');
    collectMoney(
        output,
        'monthlyLivingExpenses',
        text,
        [
            moneyAfter(
                'monthly living expenses|monthly living costs|' +
                'monthly expenses|monthly spending'
            ),
            moneyBefore(
                'per month|each month|monthly|a month'
            ),
            new RegExp(
                String.raw`(?<![\w.,+\-])${AMOUNT}\s*\/\s*(?:month|mo)\b`,
                'gi'
            )
        ]
    );

    collectMoney(
        output,
        'additionalExpenses',
        text,
        [
            moneyAfter(
                'additional expenses|additional costs|' +
                'extra expenses|extra costs|other expenses'
            ),
            moneyBefore(
                'additional expenses|additional costs|' +
                'extra expenses|extra costs|other expenses'
            )
        ]
    );
}

function collectPersonalBudget(output, text) {
    collectMoney(
        output,
        'personalBudget',
        text,
        [
            moneyAfter(
                'personal budget|my budget|total budget|budget'
            ),
            moneyBefore('personal budget|total budget|budget'),
            new RegExp(
                String.raw`\bafford\b[^;.!?]{0,100}?\bwith\s+${AMOUNT}(?![\d.,]|\w)`,
                'gi'
            ),
            new RegExp(
                String.raw`\b(?:is|would)\s+${AMOUNT}\s+(?:be\s+)?enough\b`,
                'gi'
            )
        ]
    );
}

export function interpretBudget(
    value,
    { active = false, expectedField = null } = {}
) {
    const output = result();

    if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > MAX_INPUT_LENGTH
    ) {
        addIssue(output, null, 'invalid_input');
        return output;
    }

    // Allow sentence-ending punctuation after monetary amounts
    // without removing internal decimal separators.
    let text = normalizeText(value)
        .replace(/(?<=[0-9km])\.(?=\s*$)/, '');
    // Explicit corrections replace the rejected value; an isolated negation is
    // never interpreted as a positive monetary assumption.
    text = text.replace(/\bnot\s+(?:rm\s*|myr\s*)?\d[\d,. ]*\s*[km]?\s*,?\s*(?:make it|use|change (?:it )?to)\s+/g, '');

    if (
        /^(?:cancel|stop|exit|discard|clear)\s+(?:my\s+|the\s+)?(?:budget|budget plan|budget planning)[.!]?$/.test(text)
    ) {
        output.intent = 'cancel_budget';
        return output;
    }

    // Do not intercept ordinary scholarship or loan
    // information requests.
    if (
        /\b(?:scholarships?|loans?|ptptn|mara|epf)\b/.test(text) &&
        FUNDING_INFORMATION.test(text) &&
        !HYPOTHETICAL.test(text) && !BUDGET_INTENT.test(text)
    ) {
        return output;
    }

    // Preserve ordinary programme-fee, curriculum and
    // detailed-simulation inquiries.
    if (
        !BUDGET_INTENT.test(text) &&
        /\b(?:tuition fees?|programme fees?|course fees?|trimester fees?|curriculum|prerequisites?|academic simulation)\b/.test(text)
    ) {
        return output;
    }

    collectPersonalBudget(output, text);
    collectExpenses(output, text);
    if (!/\b(?:programme|course|academic)\s+(?:duration|lasts|is|takes)\b/.test(text) || /\bplanning\b|\bplan for\b/.test(text)) collectDuration(output, text);
    collectFunding(output, text);
    collectExplicitZeroes(output, text);
    const fieldFor = clause => /\b(?:personal budget|my budget|total budget|afford)\b/.test(clause) ? 'personalBudget' : /scholarship/.test(clause) ? 'hypotheticalScholarship' : /loan|borrow/.test(clause) ? 'hypotheticalLoan' : /additional|extra|other expenses/.test(clause) ? 'additionalExpenses' : /monthly|living|per month|\/month/.test(clause) ? 'monthlyLivingExpenses' : expectedField || 'personalBudget';
    for (const clause of text.split(/;|[!?]|\.(?!\d)/)) {
        if (/\b(?:usd|sgd|eur|gbp)(?=\d|\s|$)|\bdollars?\b|[$€£]/.test(clause)) addIssue(output, fieldFor(clause), 'unsupported_currency');
        if (/(?:rm|myr)\s*\d[\d,. ]*\s*[km]?\s*(?:or|to|[-/])\s*(?:rm|myr)?\s*\d/i.test(clause)) addIssue(output, fieldFor(clause), 'conflicting_values');
        if (/\b(?:not|don't|do not|never)\s+(?:(?:assume|use|include)\s+)?(?:rm|myr)\s*\d/.test(clause)) addIssue(output, fieldFor(clause), 'negated_assumption');
        for (const m of clause.matchAll(/\b(?:rm|myr)\s*[+-]?\s*\d[\d,. ]*\s*(?:[km]\b)?/g)) { const token = m[0].trimEnd(); if (normalizeBudgetMoney(token) === null || /^[\w.]/.test(clause.slice(m.index + token.length))) addIssue(output, fieldFor(clause), 'invalid_value'); }
        if (active && /\b(?:my|i (?:have|received|receive|got))\b/.test(clause) && /scholarship|loan/.test(clause) && /(?:rm|myr)\s*\d/.test(clause) && !HYPOTHETICAL.test(clause)) addIssue(output, fieldFor(clause), 'hypothetical_confirmation_required');
    }

    // A bare amount is meaningful only when the active
    // budget conversation explicitly requested that field.
    if (
        active &&
        expectedField &&
        BUDGET_FIELDS.includes(expectedField) &&
        expectedField !== 'planningMonths' &&
        Object.keys(output.entities).length === 0 &&
        output.issues.length === 0 &&
        /^(?:rm\s*|myr\s*)?[+-]?\d[\d,]*(?:\.\d+)?\s*[km]?[.!]?$/.test(text)
    ) {
        addEntity(
            output,
            expectedField,
            normalizeBudgetMoney(text.replace(/[.!]$/, ''))
        );
    }

    if (
        active &&
        expectedField === 'planningMonths' &&
        /^\d+$/.test(text)
    ) {
        const months = Number(text);

        addEntity(
            output,
            'planningMonths',
            Number.isInteger(months) &&
                months >= 1 &&
                months <= 240
                ? months
                : null
        );
    }

    const extracted = Object.keys(output.entities);

    const explicitBudget =
        BUDGET_INTENT.test(text) ||
        /\b(?:is|would)\s+(?:rm|myr)\s*[\d,.]+\s*[km]?\s+(?:be\s+)?enough\b/.test(text);

    const financialAssumption =
        extracted.some(field => field !== 'planningMonths');

    if (
        explicitBudget ||
        financialAssumption ||
        (active && (extracted.length || output.issues.length))
    ) {
        output.intent = active
            ? 'update_budget'
            : 'budget_planning';
    } else {
        // A duration alone does not start budget planning.
        return result();
    }

    output.missing = BUDGET_FIELDS.filter(
        field => !Object.hasOwn(output.entities, field)
    );

    output.requiresConfirmation = true;

    return output;
}
