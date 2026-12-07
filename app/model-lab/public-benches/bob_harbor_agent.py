"""Bob as a Harbor agent (Terminal-Bench 2.1, DeepSWE v1.1 through pier).

Use:  harbor run ... -a bob_harbor_agent:BobAgent --ae BOB_BRAIN_URL=http://<host>:8080
Needs on the host, beside this file (or set BOB_KIT_DIR):
  node/        a Node 22+ linux-x64 folder (bin/node)
  bob/         Bob's app/src, app/public/*.js and app/package.json at the commit under test
  bench-agent.mjs
Optional --ae keys: BOB_EFFORT (low|medium|high|extreme, default medium), BOB_CTX (default 131072),
BOB_MAX (reply cap per step, default 8192), BOB_BRAIN_KEY.
Bob runs inside the task container, so his tools act there, as on a person's computer.
"""
import os
import shlex
from pathlib import Path

from harbor.agents.base import BaseAgent
from harbor.environments.base import BaseEnvironment
from harbor.models.agent.context import AgentContext

KIT = Path(os.environ.get("BOB_KIT_DIR", Path(__file__).resolve().parent))
HOME = "/opt/bob-bench"


class BobAgent(BaseAgent):
    @staticmethod
    def name() -> str:
        return "bob"

    def version(self) -> str:
        return os.environ.get("BOB_VERSION", "dev")

    def _env(self, key: str, default: str = "") -> str:
        return self._get_env(key) or os.environ.get(key) or default

    async def setup(self, environment: BaseEnvironment) -> None:
        await environment.exec(f"mkdir -p {HOME}", user="root")
        await environment.upload_dir(KIT / "node", f"{HOME}/node")
        await environment.upload_dir(KIT / "bob", f"{HOME}/bob")
        await environment.upload_file(KIT / "bench-agent.mjs", f"{HOME}/bench-agent.mjs")
        r = await environment.exec(f"chmod +x {HOME}/node/bin/node && {HOME}/node/bin/node --version", user="root")
        if r.return_code != 0:
            raise RuntimeError(f"Node does not run in this task's container: {r.stderr or r.stdout}")

    async def run(self, instruction: str, environment: BaseEnvironment, context: AgentContext) -> None:
        url = self._env("BOB_BRAIN_URL")
        if not url:
            raise RuntimeError("Set BOB_BRAIN_URL with --ae BOB_BRAIN_URL=http://<brain host>:<port>")
        here = (await environment.exec("pwd")).stdout.strip() or "/app"
        local = self.logs_dir / "instruction.txt"
        local.write_text(instruction)
        await environment.upload_file(local, f"{HOME}/instruction.txt")
        out = f"{self.environment_logs_dir}/bob-run.jsonl"
        cmd = " ".join(shlex.quote(x) for x in [
            f"{HOME}/node/bin/node", f"{HOME}/bench-agent.mjs", "--bob", f"{HOME}/bob", "--url", url, "--cwd", here,
            "--instruction", f"{HOME}/instruction.txt", "--out", out,
            "--effort", self._env("BOB_EFFORT", "medium"), "--ctx", self._env("BOB_CTX", "131072"),
            "--max", self._env("BOB_MAX", "8192"), "--model", self.model_name or "bench-brain",
        ])
        env = {"BOB_BRAIN_KEY": self._env("BOB_BRAIN_KEY", "none")}
        r = await environment.exec(f"mkdir -p {self.environment_logs_dir} && {cmd}", cwd=here, env=env)
        (self.logs_dir / "bob-stdout.txt").write_text((r.stdout or "") + "\n--- stderr ---\n" + (r.stderr or ""))
