import { clipText } from "../sidebar/layout"

/**
 * A repository path as the file name followed by its folder, fitting `max` columns: the name is what
 * you scan for, so it comes first and stays whole; the folder after it is cut at the end.
 */
export function fitPath(path: string, max: number): { name: string; dir: string } {
  const slash = path.lastIndexOf("/")
  const name = path.slice(slash + 1)
  const dir = slash >= 0 ? path.slice(0, slash) : ""
  if (name.length >= max) return { name: clipText(name, max), dir: "" }
  const room = max - name.length - 1
  return { name, dir: dir && room >= 2 ? clipText(dir, room) : "" }
}
