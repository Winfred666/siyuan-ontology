export function elevationDialog(title: string, provider: string, signal: AbortSignal) {
    const dialog = document.createElement("dialog");
    dialog.className = "ontology-root ontology-elevation";
    dialog.setAttribute("aria-label", title);
    dialog.innerHTML = `<strong></strong><pre></pre><small></small><p role="status"></p><div></div>
        <footer><button>Cancel</button><button></button></footer>`;
    dialog.querySelector("strong")!.textContent = title;
    dialog.querySelector("small")!.textContent = provider;
    const [cancel, accept] = dialog.querySelectorAll("button");
    const password = document.createElement("input");
    password.type = "password";
    password.autocomplete = "off";
    password.placeholder = "Password";
    password.setAttribute("aria-label", "Password");
    password.style.cssText = "box-sizing:border-box;width:100%;padding:8px;font:inherit;color:inherit;background:var(--canvas-surface);border:1px solid var(--canvas-border);border-radius:5px";
    dialog.querySelector("div")!.attachShadow({ mode: "closed" }).append(password);
    document.body.append(dialog);
    return {
        show(target: string, summary: string, challenge?: { retry?: boolean }) {
            dialog.querySelector("pre")!.textContent = target + "\n" + summary;
            dialog.querySelector("p")!.textContent = challenge?.retry ? "Incorrect password. Try again." : "";
            password.hidden = !challenge;
            accept.textContent = challenge ? "Authorize" : title;
            signal.throwIfAborted();
            return new Promise<boolean>(resolve => {
                const abort = () => finish(false);
                signal.addEventListener("abort", abort, { once: true });
                function finish(approved: boolean) {
                    signal.removeEventListener("abort", abort);
                    dialog.close();
                    resolve(approved);
                }
                dialog.oncancel = () => finish(false);
                cancel.onclick = () => finish(false);
                accept.onclick = event => { if (event instanceof MouseEvent && event.isTrusted) finish(true); };
                password.onkeydown = event => {
                    if (event.isTrusted && event.key === "Enter") {
                        event.preventDefault();
                        finish(true);
                    }
                };
                dialog.showModal();
                (challenge ? password : cancel).focus();
            });
        },
        takeSecret() {
            const secret = password.value;
            password.value = "";
            return secret;
        },
        dispose() {
            password.value = "";
            dialog.remove();
        },
    };
}
