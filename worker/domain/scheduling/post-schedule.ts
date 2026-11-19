type StageOpening =
  | { status: "SCHEDULED"; startAt: string }
  | { status: "OPEN_NOW" }
  | { status: "CLOSED" };

/** Post-Test can share the Pre-Test window, but a separate opening cannot precede it. */
export function postStartsBeforePre(pre: StageOpening, post: StageOpening, now = Date.now()): boolean {
  if (pre.status === "SCHEDULED") {
    const preStart = Date.parse(pre.startAt);
    if (post.status === "SCHEDULED") return Date.parse(post.startAt) < preStart;
    return post.status === "OPEN_NOW" && now < preStart;
  }
  const currentMinute = Math.floor(now / 60_000) * 60_000;
  return pre.status === "OPEN_NOW" && post.status === "SCHEDULED" && Date.parse(post.startAt) < currentMinute;
}
