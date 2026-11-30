import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth-session";
import {
  getUserEpisodeDetail,
  serializeEpisodeDetail,
} from "@/lib/episodes/queries";

export async function GET(
  _request: Request,
  context: RouteContext<"/api/episodes/[id]">,
) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { id } = await context.params;
  const detail = await getUserEpisodeDetail(session.user.id, id);

  if (!detail) {
    return NextResponse.json(
      { error: "Episode not found." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(serializeEpisodeDetail(detail), {
    headers: { "Cache-Control": "no-store" },
  });
}
