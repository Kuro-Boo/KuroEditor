/** 章(見出し 1)を囲む縁。形は縁デザイン辞書(frames.entamy.com)の 1 件と同じ。 */
export interface ChapterFrame {
  svg: string
  slice: number
  width: number
  colors: { light: string; dark: string }
}
export function isChapterFrame(frame: unknown): frame is ChapterFrame
export function applyChapterFrame(el: HTMLElement, frame: ChapterFrame | null | undefined, dark?: boolean): void
