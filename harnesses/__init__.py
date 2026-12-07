"""Pluggable AI coding agent harnesses for RemoteAI IDE."""
from harnesses.base import AgentHarness, HarnessResult
from harnesses.registry import get_harness, list_harnesses

__all__ = ["AgentHarness", "HarnessResult", "get_harness", "list_harnesses"]

