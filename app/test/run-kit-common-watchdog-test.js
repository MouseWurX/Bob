// The rental stall watchdog (6 Dec 2026, model-lab/AGENTS.md section 3): the Qwen 4 Bobs rerun's download crawled for
// 3 hours and its "still running" beat lines kept the old 30-minute check quiet. This reads kit-common's text only, so
// it runs on every computer; the behaviour itself is proven by kit-common/test-watchdog.sh, a dry run on Linux with
// fake slow downloads, stuck steps and beat lines (no GPU, no network, no money).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const check = (name, ok) => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); };
const here = path.dirname(fileURLToPath(import.meta.url));
const kc = path.join(here, '..', 'model-lab', 'kit-common');
const read = (f) => fs.readFileSync(path.join(kc, f), 'utf8').replace(/\r\n/g, '\n');
const sh = read('safety.sh'), chk = read('safety_check.py'), dry = read('test-watchdog.sh'), readme = read('README.md');

check('every download can go through kc_download, with a 20 MB/s floor by default', /^kc_download\(\) \{/m.test(sh) && /KC_DL_MIN_MBS:-20\}/.test(sh));
check('the floor reads both disk and network bytes and keeps the faster', /kc_dl_bytes/.test(sh) && /kc_net_rx/.test(sh) && /drate > nrate \? drate : nrate/.test(sh));
check('a crawl stops the whole run through kc_stop', /kc_stop "DOWNLOAD TOO SLOW/.test(sh) && /^kc_stop\(\) \{/m.test(sh));
check('kc_stop packs first and stops a run started from a child script too', /kc_live_pack \)/.test(sh) && /KC_MAIN_PID=\$BASHPID; export KC_OUT KC_MAIN_PID/.test(sh));
check('the quiet stop is 15 minutes by default (was 30)', /KC_STALL_SECS:-900\}/.test(sh) && !/KC_STALL_SECS:-1800/.test(sh));
check('beat and heartbeat lines no longer count as progress', /KC_STALL_IGNORE:-safety\.log:stray-files\.txt\*:\*beat\*:\*heartbeat\*/.test(sh));
check('a silent step that grows the work folder counts as progress', /kc_work_bytes/.test(sh) && /KC_WORK_DIRS-\$\{W:-\}/.test(sh));
check('nothing is left running: the loops\' own sleeps are stopped on exit', /pkill -TERM -P "\$KC_LIVE_PID,\$KC_WATCH_PID"/.test(sh));
check('the kit check refuses raw downloads in any script of the kit', /downloads without kc_download/.test(chk) && /os\.walk\(kit_dir\)/.test(chk) && /kc-small-download/.test(chk));
check('the kit check refuses turning the floor off or a quiet limit over 30 minutes', /KC_DL_MIN_MBS to 0/.test(chk) && /over 30 minutes/.test(chk));
check('the dry run covers the crawl, a beat-only stuck step, a slow working job and a silent step', ['run_case crawl', 'run_case beat', 'run_case slowjob', 'run_case silent', 'run_case fast', 'run_case net'].every((c) => dry.includes(c)));
check('the dry run deletes its temp folder and checks for leftover processes', /rm -rf "\$\{T:\?\}"/.test(dry) && /no process left running/.test(dry));
check('the README explains the Dec 6 watchdog', /Dec 6/.test(readme) && /kc_download/.test(readme));

// Dec 22 (the owner: "fix your shitty kits though"): a run spent its whole cap writing files nobody had timed, and scored nothing
const bud = read('budget.sh'), dryb = read('test-budget.sh');
check('safety.sh loads the budget and starts its clock; the loop ends with the run', /budget\.sh/.test(sh) && /kc_budget_start/.test(sh) && /KC_CAP_PID/.test(sh));
check('a plan that cannot fit stops the run early; extras go first; scoring and saving keep their time', /^kc_check_fit\(\) \{/m.test(bud) && /stopped early, before the expensive part/.test(bud) && /fits without the extras/.test(bud) && /^kc_reserve\(\)/m.test(bud));
check('llama-quantize is timed on the pod, with the threads the pod may use', /^kc_quant_trial\(\) \{/m.test(bud) && /cpu\.max/.test(bud));
check('a file we already have is used only when its checksum matches', /^kc_have\(\) \{/m.test(bud) && /sha256 does not match/.test(read('have.py')));
check('the kit check refuses a kit with no plan, an untimed llama-quantize, or nproc', /kc_plan_wrap/.test(chk) && /without kc_quant_trial/.test(chk) && /nproc/.test(chk));
check('the budget dry run covers tiny caps, a stuck step and extras', ['run stuck', 'run extra'].every((c) => dryb.includes(c)) && /nothing is left running/.test(dryb));
check('the README explains the Dec 22 budget', /Dec 22/.test(readme) && /kc_check_fit/.test(readme) && /RATE_USD_H/.test(readme));

// Dec 23 (the owner: "the planner needs to prevent that shit before it goes full send with the model"): a plan that would lose stops first
const gate = read('gate.sh');
check('a kit that rounds a model without the three gate calls is refused, and no comment excuses it', /kc_gate/.test(chk) && /'run', 'trial', 'require'/.test(chk) && !/kc-no-(gate|sweep)/.test(chk));
check('a stopped gate ends the kit, saves what was measured, and nothing goes past it', /GATE STOPPED THE RUN/.test(gate) && /\$OUT\/gate/.test(gate) && !/GATE_OVERRIDE|--rehearse/.test(gate));
// Dec 24 (the owner: "MAKE SURE YOU DELETE ANY SCRIPT THAT LETS YOU EVEN TRY TO NOT CHECK EVERYTHING FIRST"): what planned from calculated prices, or rounded without the tests, stays gone
const pod = fileURLToPath(new URL('../model-lab/forge/pod/', import.meta.url));
const gone = ['rco_pick.py', 'quant_recipe.py', 'recipes', 'tensor_err', 'gsq', ...['plain_drift', 'plain_plan', 'plain_correct', 'plain_probe', 'parts_drift', 'plan_guard', 'plan_stability', 'split_plan', 'ik_plan', 'wick_plan', 'wick_cut_cost', 'iq_round', 'trl_parts', 'trl_run', 'book/wickbook_quant'].map((f) => `trellis/${f}.py`), ...['wick-moe', 'wick-nano', 'wick-small', 'inkling-trl', 'trl-pilot'].map((f) => `trellis/${f}.sh`)];
check('no script here plans or rounds a model without every part tested', gone.every((f) => !fs.existsSync(path.join(pod, f))), gone.filter((f) => fs.existsSync(path.join(pod, f))).join(' '));

// Dec 24 (the owner: "Our kit must make too many assumptions before proceeding"): the pod, the card memory, the steps, the prices and the plans are checked first
const chks = read('checks.sh'), dryc = read('test-checks.sh');
check('safety.sh loads the checks, looks at the pod first and works to the laptop\'s cap when that is lower', /checks\.sh/.test(sh) && /kc_pod_facts \|\| return 1/.test(sh) && /kc_driver_cap/.test(bud) && /DRIVER_CAP_USD/.test(chks));
check('every check ends the run through kc_stop', ['kc_pod_needs', 'kc_card_proof', 'kc_small_pass', 'kc_sweep_ok', 'kc_lists_ok', 'kc_state'].every((f) => new RegExp(`^${f}\\(\\) \\{[\\s\\S]*?kc_stop[\\s\\S]*?^\\}`, 'm').test(chks)));
check('a new kit without the sweep, the lists, the card proof or the small pass is refused', ['kc_sweep_ok', 'kc_lists_ok', 'kc_card_proof', 'kc_small_pass'].every((f) => chk.includes(f)) && /go through kc_gate/.test(chk));
check('what a restart needs is saved on every exit, and its time is kept free', /trap 'trap "" TERM INT HUP; kc_state_save; kc_live_pack[^\n]*\.done"' EXIT/.test(sh) && /trap 'kc_state_save; kc_live_pack; exit 143' TERM INT HUP/.test(sh) && /^kc_last\(\) \{.*kc_state_secs/m.test(bud));
check('the dry run plays the failures of Dec 24 again', ['run oom', 'run tight', 'run gate', 'run prices', 'run lists', 'run cap', 'run nozero', 'run smallskip'].every((c) => dryc.includes(c)));
check('the README explains the Dec 24 checks', /checks\.sh \(Dec 24/.test(readme) && /kc_small_pass/.test(readme));

// Dec 25: a kit that passed every check failed twice at its start on a paid pod, over what only our own machines had
const bare = read('bare_start.sh'), bchk = read('bare_check.py'), dryd = read('test-bare.sh'), zip = read('make-kit-zip.sh');
check('a kit that was not started bare, or was changed since, is refused', /bare_check\.record\(top\)/.test(chk) && /bare_check\.faults\(top\)/.test(chk) && /changed after its bare start/.test(bchk));
check('a kit is started bare before it is zipped, with the laptop\'s job', zip.indexOf('bare_start.sh" "$T') > 0 && zip.indexOf('bare_start.sh" "$T') < zip.indexOf('zip -qr'));
check('the bare start gives a kit an empty environment', /env -i /.test(bare) && /unshare -m/.test(bare));
check('the dry run plays the failures of Dec 25 again', ['kit var', 'kit hidden', 'kit module', 'kit fs', 'kit skip'].every((c) => dryd.includes(c)));
check('the README explains the bare start', /bare_start\.sh \+ bare_check\.py \(Dec 25/.test(readme));

check('an upload check lets Hugging Face add its own lines to .gitattributes', /gone = \[l for l in a if l not in b\]/.test(read('hf_page.py')) && /use kit-common\/hf_page\.py/.test(bchk) && /hf_page\.py \(Dec 27/.test(readme));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
