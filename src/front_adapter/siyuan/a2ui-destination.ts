import { Dialog } from "siyuan";

export function chooseA2UINotebook(notebooks: { id: string; name: string }[]): Promise<string> {
    return new Promise((resolve, reject) => {
        let confirmed = false;
        const dialog = new Dialog({ title: "Save A2UI draft", content: '<form class="b3-dialog__content"><label>Native notebook <select class="b3-select" required></select></label><p>A new .a2ui document will be created here.</p><button class="b3-button" type="submit">Save</button></form>',
            width: "440px", destroyCallback: () => { if (!confirmed) reject(new Error("Save cancelled. Draft retained.")); } });
        const form = dialog.element.querySelector("form")!;
        const select = form.querySelector("select")!;
        for (const notebook of notebooks) {
            const option = select.ownerDocument.createElement("option");
            option.value = notebook.id;
            option.textContent = notebook.name;
            select.append(option);
        }
        form.addEventListener("submit", event => {
            event.preventDefault();
            if (!select.value) return;
            confirmed = true;
            resolve(select.value);
            dialog.destroy();
        });
    });
}
