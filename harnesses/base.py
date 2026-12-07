"""Abstract interface for pluggable AI coding agent harnesses."""
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Awaitable, Callable, Optional

ChunkCallback = Callable[[str], Awaitable[None]]


@dataclass
class HarnessResult:
    """Normalized execution result from any coding agent harness."""

    status: str  # "success" | "error" | "timeout"
    exit_code: int
    raw_output: str
    stderr: str = ""
    duration_seconds: float = 0.0
    # Real usage metrics reported by the harness/provider (None if not reported)
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    cost_usd: Optional[float] = None
    harness_name: str = "unknown"
    metadata: dict = field(default_factory=dict)


class AgentHarness(ABC):
    """Base class for all agent execution harnesses (Aider, Claude Code, Gemini CLI, etc.)."""

    name: str = "base"
    description: str = ""

    @abstractmethod
    async def run(
        self,
        prompt: str,
        repo_path: str,
        model: str,
        timeout: float = 300.0,
        on_chunk: Optional[ChunkCallback] = None,
        test_cmd: Optional[str] = None,
    ) -> HarnessResult:
        """Execute a prompt against repo_path and return a normalized HarnessResult."""
        raise NotImplementedError

