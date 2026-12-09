import { handle, json, parseId } from "@/lib/http";
import { similarEvents } from "@/lib/search";

type Context = RouteContext<"/api/events/[id]/similar">;

/** Paling banyak tiga acara mendatang yang maknanya paling mirip. Kosong selama acara belum diindeks. */
export const GET = handle(async (_request, context: Context, t) => {
  const id = parseId((await context.params).id, t.fields.eventId);
  return json(await similarEvents(id));
});
