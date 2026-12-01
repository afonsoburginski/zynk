import { loadFileSnapshot } from "../../../features/sidebar/files"
import { usePolledLoad } from "./use-polled-load"

/** The session directory's file tree, reloaded when `refreshKey` changes and on a timer. */
export function useFileSnapshot(cwd: string, refreshKey: number, working = false) {
  const { data, error, reload } = usePolledLoad(() => loadFileSnapshot(cwd), `${cwd}\0${refreshKey}`, working)
  return { snapshot: data, error, reload }
}
