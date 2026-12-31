// src/ocaml-highlighter.js

import {
    Registry,
    INITIAL
} from "vscode-textmate";

import {
    loadWASM,
    OnigScanner,
    OnigString
} from "vscode-oniguruma";

import ocamlGrammar from "./grammars/ocaml.json";
import interfaceGrammar from "./grammars/ocaml.interface.json";
import ocamldocGrammar from "./grammars/ocamldoc.json";

const grammars = new Map([
    [ocamlGrammar.scopeName, ocamlGrammar],
    [interfaceGrammar.scopeName, interfaceGrammar],
    [ocamldocGrammar.scopeName, ocamldocGrammar]
]);

let initialization = null;
let grammar = null;

const OPEN_BRACKETS = {
    "(": ")",
    "[": "]",
    "{": "}"
};

const CLOSE_BRACKETS = new Set([
    ")",
    "]",
    "}"
]);

export function initializeHighlighter() {
    if (!initialization) {
        initialization = initialize().catch(error => {
            initialization = null;
            throw error;
        });
    }

    return initialization;
}

async function initialize() {
    const response = await fetch(
        new URL("./onig.wasm", import.meta.url)
    );

    if (!response.ok) {
        throw new Error(
            `Unable to load Oniguruma WASM: ${response.status}`
        );
    }

    await loadWASM(await response.arrayBuffer());

    const onigLib = {
        createOnigScanner(patterns) {
            return new OnigScanner(patterns);
        },

        createOnigString(value) {
            return new OnigString(value);
        }
    };

    const registry = new Registry({
        onigLib: Promise.resolve(onigLib),

        loadGrammar(scopeName) {
            if (grammars.has(scopeName)) {
                return grammars.get(scopeName);
            }

            // The OCamldoc grammar can embed HTML and LaTeX.
            // These fallback grammars preserve their contents as text.
            if (
                scopeName === "text.html.basic" ||
                scopeName === "text.tex.latex"
            ) {
                return {
                    scopeName,
                    patterns: []
                };
            }

            return null;
        }
    });

    grammar = await registry.loadGrammar("source.ocaml");

    if (!grammar) {
        throw new Error("Unable to load the OCaml TextMate grammar");
    }
}

export function highlight(source) {
    if (!grammar) {
        throw new Error(
            "OCaml highlighter has not been initialized"
        );
    }

    const bracketStack = [];
    let ruleStack = INITIAL;
    let html = "";

    // Keep line endings separate so TextMate receives individual lines
    // while the returned HTML preserves the original source.
    const parts = source.split(/(\r\n|\r|\n)/);

    for (let i = 0; i < parts.length; i += 2) {
        const line = parts[i];

        const result = grammar.tokenizeLine(
            line,
            ruleStack
        );

        ruleStack = result.ruleStack;

        html += renderLine(
            line,
            result.tokens,
            bracketStack
        );

        if (i + 1 < parts.length) {
            html += parts[i + 1];
        }
    }
    console.log(html)
    return html;
}

function renderLine(line, tokens, bracketStack) {
    let html = "";

    for (const token of tokens) {
        const text = line.slice(
            token.startIndex,
            token.endIndex
        );

        if (text === "") {
            continue;
        }

        const scopes = token.scopes.flatMap(
            scope => scope.split(/\s+/)
        );

        const classes = [
            ...new Set(
                scopes
                    .filter(scope => !scope.startsWith("source."))
                    .map(scope =>
                        "highlight-" +
                        scope.replace(/\.ocaml$/, "").replace(/\./g, "-")
                    )
            )
        ].join(" ");

        const insideStringOrComment = scopes.some(
            scope =>
                scope.startsWith("string.") ||
                scope.startsWith("comment.")
        );

        let content = "";

        for (const character of text) {
            const bracketClass = insideStringOrComment
                ? null
                : colourBracket(character, bracketStack);

            const escaped = escapeHtml(character);

            if (bracketClass) {
                content +=
                    `<span class="${bracketClass}">` +
                    escaped +
                    "</span>";
            } else {
                content += escaped;
            }
        }

        if (classes) {
            html += `<span class="${classes}">${content}</span>`;
        } else {
            html += content;
        }
    }

    return html;
}

function colourBracket(character, stack) {
    if (Object.hasOwn(OPEN_BRACKETS, character)) {
        const colour = stack.length % 3;

        stack.push({
            close: OPEN_BRACKETS[character],
            colour
        });

        return `bracket-${colour}`;
    }

    if (CLOSE_BRACKETS.has(character)) {
        const top = stack.at(-1);

        if (top?.close === character) {
            stack.pop();
            return `bracket-${top.colour}`;
        }

        return `bracket-${Math.max(0, stack.length - 1) % 3}`;
    }

    return null;
}

function escapeHtml(value) {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}