# Siyuan ontology

Map nested SiYuan notes on a canvas, review agent edits and edit OpenUI blocks in place.

**[Quick install](https://github.com/Winfred666/siyuan-ontology/blob/main/README.md#quick-install)**

## Showcase

![SiYuan Ontology frame with Tide pools and Dune trail nested inside Field notes, beside Weekly sightings and Survey plan](asset/ontology-canvas.png)

*Parent notes become frames. Open a card to edit the original note.*

![Survey plan shows sunrise replacing noon beside its Pending entry](asset/diff-pending.png)

*Open a change from Pending to compare, accept or revert it.*

## Quick install

Requires SiYuan Desktop 3.8.5+, Git, Node.js 24+ and pnpm 11.4.0.

```sh
git clone https://github.com/Winfred666/siyuan-ontology.git
cd siyuan-ontology
pnpm install --frozen-lockfile
pnpm build
```

1. In **Settings → Marketplace → Downloaded → Plugin**, choose **Install local package** and select `package.zip` from the repository root.
2. Click **Confirm** or enable **Ontology Canvas** in the plugin list.
3. Click **Open Ontology Canvas** (the graph icon in the top toolbar).

If **Install local package** is missing, close SiYuan and unzip the package into `data/plugins/ontology/` in your workspace. Check that `plugin.json` is directly inside that folder, reopen SiYuan and continue at step 2.

<details>
<summary>Install with an agent</summary>

1. **Plugin (once per workspace).** Confirm the target workspace with the user.
   If **Ontology Canvas** is missing, build and install `package.zip` as above. Enable it if needed.
   Check for **Open Ontology Canvas** in the toolbar.
   Use **Ontology Setup** on first run or **Open Setup** in the plugin settings.
2. **Vault.** Prefer a new notebook for guidance. If none is available, ask the user before creating one
   or using an existing notebook. Select the agreed notebook and click **Install / open starter**.
   If prompted, wait for the user’s permission to import before clicking **Confirm import**.
   Verify that `index` opens, then reopen Setup.
3. **Frontend Prefabs (optional).** Run the displayed Bash command outside the plugin and workspace.
   It creates an external `prefab-starter` project and runs `pnpm run deploy`.
   Check for `Deployed: Diagram, FileExplorer, Git`, then reload SiYuan. Deploy updates from the same project.
4. **Agent Setup.** Review tool permissions with the user, then click **Apply Agent Setup**.
   With native authentication enabled, follow **External agent handoff** to connect to SiYuan’s `/mcp`
   over Streamable HTTP. Keep the API token in the client’s secret store.
   Check that `tools/list` includes Ontology tools. Use the real conversation or issue URI as `agent_uri` for edits.
   Ask the user to initialize the data repo key before sidechat writes.
5. **Backend `/exec` (optional).** This service starts at login and runs shell commands under the user’s account.
   Only with the user’s explicit approval, select **I understand; show execution script** in **/exec**,
   run the displayed installer and wait for the checkmark beside **/exec**.
   Click **Finish** even if you skipped the service.

</details>

**Optional:** The [command companion](docs/companion.md) (`src/exec_provider`) can run commands as your user. Keep it on loopback or behind trusted access controls.

[Development](docs/development.md) · [Native SDK](docs/kernel-plugin.md)
