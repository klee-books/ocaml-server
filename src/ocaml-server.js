// src/ocaml-server.js

import {
    initializeHighlighter,
    highlight as highlightOcaml
} from "../ocaml-highlighter.js";

let runtimeReady = null;
let mountedVfs = null;

const MOUNT_POINT = "/klee";

export async function initialize(filepath, vfs) {
    await initializeHighlighter();
    await loadRuntime();

    // Syntax-only operation.
    if (vfs === null) {
        return {
            initializationResult: {
                result: "",
                errorReport: []
            },

            errorReport: [],

            do() {
                throw new Error(
                    "Cannot execute code in a syntax-only service"
                );
            },

            say() {
                throw new Error(
                    "Cannot execute code in a syntax-only service"
                );
            },

            highlight(source) {
                return highlightOcaml(source);
            }
        };
    }

    if (!filepath) {
        throw new Error(
            "A filepath is required when initializing an OCaml service"
        );
    }

    mountVfs(vfs);

    const mainFile = vfs.normalize(filepath);

    const service = {
        errorReport: [],

        do(line) {
            const isMainFile = line === "";

            const source = isMainFile
                ? new TextDecoder().decode(vfs.readFile(mainFile))
                : line;

            const filename = isMainFile
                ? mainFile
                : "=stdin";

            const evaluation = isMainFile
                ? window.kleeOcamlEvaluate(filename, source)
                : window.kleeOcamlEvaluateRepl(filename, source);

            return {
                result: evaluation.output,

                errorReport: evaluation.errorReport.map(error => ({
                    ...error,
                    sourceFile: error.sourceFile === null
                        ? null
                        : sourcePath(error.sourceFile)
                }))
            };
        },

        say(line) {
            return this.do(line);
        },

        highlight(source) {
            return highlightOcaml(source);
        }
    };

    service.initializationResult = service.do("");

    return service;
}

function mountVfs(vfs) {
    if (mountedVfs === vfs) {
        return;
    }

    if (mountedVfs !== null) {
        throw new Error(
            "The OCaml toplevel is already mounted on a different VFS"
        );
    }

    window.kleeVfs = vfs;
    window.kleeOcamlMountVfs(MOUNT_POINT);

    mountedVfs = vfs;
}

function loadRuntime() {
    if (runtimeReady) {
        return runtimeReady;
    }

    runtimeReady = new Promise((resolve, reject) => {
        const script = document.createElement("script");

        script.src = new URL(
            "../toplevel.js",
            import.meta.url
        ).href;

        script.onload = () => {
            if (
                typeof window.kleeOcamlEvaluate !== "function" ||
                typeof window.kleeOcamlEvaluateRepl !== "function" ||
                typeof window.kleeOcamlMountVfs !== "function"
            ) {
                reject(
                    new Error(
                        "OCaml toplevel loaded without its Klee functions"
                    )
                );
                return;
            }

            resolve();
        };

        script.onerror = () => {
            reject(
                new Error(
                    `Unable to load OCaml toplevel: ${script.src}`
                )
            );
        };

        document.head.appendChild(script);
    }).catch(error => {
        runtimeReady = null;
        throw error;
    });

    return runtimeReady;
}

function sourcePath(path) {
    const prefix = `${MOUNT_POINT}/`;

    if (path.startsWith(prefix)) {
        return path.slice(prefix.length);
    }

    return path;
}