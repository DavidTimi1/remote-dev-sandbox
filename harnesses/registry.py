"""
Harness Registry: supports Aider (default) plus ready-to-enable adapters for
Claude Code CLI and Gemini CLI so harnesses can be swapped per session.
"""
import json
import time
import shutil
import asyncio
from typing import Optional

from backend.security import mask_secrets
from harnesses.base import AgentHarness, HarnessResult, ChunkCallback
from harnesses.aider_harness import AiderHarness


class ClaudeCodeHarness(AgentHarness):
    name = "claude-code"
    description = "Anthropic Claude Code CLI headless autonomous agent (requires `claude` CLI)"

    async def run(
        self,
        prompt: str,
        repo_path: str,
        model: str,
        timeout: float = 300.0,
        on_chunk: Optional[ChunkCallback] = None,
        test_cmd: Optional[str] = None,
    ) -> HarnessResult:
        start = time.monotonic()
        if not shutil.which("claude"):
            return HarnessResult(
                status="error",
                exit_code=-1,
                raw_output="",
                stderr="`claude` CLI is not installed on this host. Switch harness to `aider` or install Claude Code.",
                duration_seconds=0.0,
                harness_name=self.name,
            )
        cmd = ["claude", "-p", prompt, "--output-format", "json"]
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=repo_path,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
            stdout_str = mask_secrets(stdout_b.decode("utf-8", errors="replace"))
            stderr_str = mask_secrets(stderr_b.decode("utf-8", errors="replace"))
            inp = out = cost = None
            text_result = stdout_str
            try:
                parsed = json.loads(stdout_str)
                text_result = parsed.get("result", stdout_str)
                usage = parsed.get("usage", {})
                inp = usage.get("input_tokens")
                out = usage.get("output_tokens")
                cost = parsed.get("total_cost_usd")
            except Exception:
                pass
            if on_chunk and text_result:
                await on_chunk(text_result)
            return HarnessResult(
                status="success" if proc.returncode == 0 else "error",
                exit_code=proc.returncode or 0,
                raw_output=text_result,
                stderr=stderr_str,
                duration_seconds=time.monotonic() - start,
                input_tokens=inp,
                output_tokens=out,
                cost_usd=cost,
                harness_name=self.name,
            )
        except Exception as e:
            return HarnessResult(
                status="error",
                exit_code=-1,
                raw_output="",
                stderr=mask_secrets(str(e)),
                duration_seconds=time.monotonic() - start,
                harness_name=self.name,
            )


class GeminiCliHarness(AgentHarness):
    name = "gemini-cli"
    description = "Google Gemini CLI agent harness (requires `gemini` CLI)"

    async def run(
        self,
        prompt: str,
        repo_path: str,
        model: str,
        timeout: float = 300.0,
        on_chunk: Optional[ChunkCallback] = None,
        test_cmd: Optional[str] = None,
    ) -> HarnessResult:
        start = time.monotonic()
        if not shutil.which("gemini"):
            return HarnessResult(
                status="error",
                exit_code=-1,
                raw_output="",
                stderr="`gemini` CLI is not installed on this host. Switch harness to `aider` or install Gemini CLI.",
                duration_seconds=0.0,
                harness_name=self.name,
            )
        cmd = ["gemini", "-p", prompt]
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=repo_path,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
            stdout_str = mask_secrets(stdout_b.decode("utf-8", errors="replace"))
            stderr_str = mask_secrets(stderr_b.decode("utf-8", errors="replace"))
            if on_chunk and stdout_str:
                await on_chunk(stdout_str)
            return HarnessResult(
                status="success" if proc.returncode == 0 else "error",
                exit_code=proc.returncode or 0,
                raw_output=stdout_str,
                stderr=stderr_str,
                duration_seconds=time.monotonic() - start,
                harness_name=self.name,
            )
        except Exception as e:
            return HarnessResult(
                status="error",
                exit_code=-1,
                raw_output="",
                stderr=mask_secrets(str(e)),
                duration_seconds=time.monotonic() - start,
                harness_name=self.name,
            )


_REGISTRY: dict[str, AgentHarness] = {
    "aider": AiderHarness(),
    "claude-code": ClaudeCodeHarness(),
    "gemini-cli": GeminiCliHarness(),
}


def get_harness(name: Optional[str] = None) -> AgentHarness:
    key = (name or "aider").strip().lower()
    return _REGISTRY.get(key, _REGISTRY["aider"])


def list_harnesses() -> list[dict]:
    return [
        {"name": h.name, "description": h.description}
        for h in _REGISTRY.values()
    ]

