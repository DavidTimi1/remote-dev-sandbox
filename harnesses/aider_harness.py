"""
Upgraded Aider Harness:
- Async streaming stdout/stderr to WebSocket clients via on_chunk
- Real token/cost regex parsing from Aider's usage footer (never fabricated!)
- Optional --test-cmd verification loop
"""
import re
import time
import asyncio
from typing import Optional

from backend.security import mask_secrets
from harnesses.base import AgentHarness, HarnessResult, ChunkCallback

# Matches Aider's real token/cost summary line, e.g.:
# "Tokens: 4.2k sent, 850 received. Cost: $0.0021 message, $0.0021 session."
AIDER_TOKEN_RE = re.compile(
    r"Tokens:\s*([0-9.,]+)(k|M)?\s*sent,\s*([0-9.,]+)(k|M)?\s*received",
    re.IGNORECASE,
)
AIDER_COST_RE = re.compile(
    r"Cost:\s*\$([0-9.]+)\s*message",
    re.IGNORECASE,
)


def _parse_scaled_int(val: str, suffix: Optional[str]) -> int:
    num = float(val.replace(",", ""))
    if suffix:
        s = suffix.lower()
        if s == "k":
            num *= 1000
        elif s == "m":
            num *= 1_000_000
    return int(round(num))


# Parse only real token/cost lines emitted by Aider; return None rather than faking numbers
def parse_aider_usage(output: str) -> tuple[Optional[int], Optional[int], Optional[float]]:
    """
    Extract real token & cost numbers emitted by Aider.
    Returns (input_tokens, output_tokens, cost_usd) or (None, None, None) if absent.
    """
    inp: Optional[int] = None
    out: Optional[int] = None
    cost: Optional[float] = None

    token_matches = list(AIDER_TOKEN_RE.finditer(output))
    if token_matches:
        m = token_matches[-1]
        inp = _parse_scaled_int(m.group(1), m.group(2))
        out = _parse_scaled_int(m.group(3), m.group(4))

    cost_matches = list(AIDER_COST_RE.finditer(output))
    if cost_matches:
        try:
            cost = float(cost_matches[-1].group(1))
        except ValueError:
            cost = None

    return inp, out, cost


class AiderHarness(AgentHarness):
    name = "aider"
    description = "Git-native pair programming harness with tree-sitter repo-map (Vertex AI / multi-model)"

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
        cmd = [
            "aider",
            "--model",
            model,
            "--message",
            prompt,
            "--yes",
            "--auto-commits",
            "--no-attribute-author",
            "--attribute-co-authored-by",
            "--no-show-model-warnings",
            "--no-pretty",
        ]
        if test_cmd:
            cmd.extend(["--test-cmd", test_cmd, "--auto-test"])

        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=repo_path,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )

            stdout_lines: list[str] = []
            stderr_lines: list[str] = []

            async def _read_stream(stream, collector: list[str]):
                if not stream:
                    return
                while True:
                    line = await stream.readline()
                    if not line:
                        break
                    decoded = mask_secrets(line.decode("utf-8", errors="replace"))
                    collector.append(decoded)
                    if on_chunk:
                        try:
                            await on_chunk(decoded)
                        except Exception:
                            pass

            await asyncio.wait_for(
                asyncio.gather(
                    _read_stream(proc.stdout, stdout_lines),
                    _read_stream(proc.stderr, stderr_lines),
                    proc.wait(),
                ),
                timeout=timeout,
            )

            duration = time.monotonic() - start
            stdout_str = "".join(stdout_lines)
            stderr_str = "".join(stderr_lines)
            inp, out, cost = parse_aider_usage(stdout_str + "\n" + stderr_str)

            return HarnessResult(
                status="success" if proc.returncode == 0 else "error",
                exit_code=proc.returncode or 0,
                raw_output=stdout_str,
                stderr=stderr_str,
                duration_seconds=duration,
                input_tokens=inp,
                output_tokens=out,
                cost_usd=cost,
                harness_name=self.name,
            )

        except asyncio.TimeoutError:
            try:
                proc.kill()
            except Exception:
                pass
            return HarnessResult(
                status="timeout",
                exit_code=-1,
                raw_output="",
                stderr=f"Aider timed out after {int(timeout)}s.",
                duration_seconds=time.monotonic() - start,
                harness_name=self.name,
            )
        except FileNotFoundError:
            return HarnessResult(
                status="error",
                exit_code=-1,
                raw_output="",
                stderr="Aider CLI is not installed or not in PATH.",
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

