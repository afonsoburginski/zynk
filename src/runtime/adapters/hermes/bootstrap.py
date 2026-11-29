"""Start tui_gateway with the environment `hermes --tui` would give it.

Zynk does not re-implement Hermes launch logic. This shim asks Hermes to build the child
environment with the same functions `hermes_cli.main_tui_launch._launch_tui` uses (profile
home, .env passthrough, terminal-config bridge, launch cwd, Python path), then replaces itself
with the gateway. If any step is unavailable in the installed Hermes, it exits with code 86 so
Zynk can fall back to a direct spawn and report the degraded launch.
"""

import os
import sys

FALLBACK_EXIT = 86


def build_env(cwd: str) -> dict:
    import hermes_bootstrap

    hermes_bootstrap.harden_import_path()
    from tools.environments.local import build_subprocess_env
    from hermes_cli.config import apply_terminal_config_to_env
    from hermes_cli import main_tui_launch

    env = build_subprocess_env(scrub_secrets=False, inherit_profile_home=True)
    apply_terminal_config_to_env(env=env)
    env["HERMES_CWD"] = cwd
    if str(env.get("TERMINAL_ENV") or "local") == "local":
        env["TERMINAL_CWD"] = env["HERMES_TUI_CWD"] = cwd
    else:
        env.pop("HERMES_TUI_CWD", None)
    main_tui_launch._apply_tui_python_env(env)
    env["ZYNK_LAUNCH"] = "hermes-env"
    return env


def main() -> None:
    cwd = os.getcwd()
    try:
        env = build_env(cwd)
    except Exception as exc:  # noqa: BLE001 - any failure means "use the direct launch"
        sys.stderr.write(f"zynk-bootstrap: cannot build Hermes launch env: {exc!r}\n")
        sys.exit(FALLBACK_EXIT)
    os.execve(sys.executable, [sys.executable, "-m", "tui_gateway.entry"], env)


if __name__ == "__main__":
    main()
