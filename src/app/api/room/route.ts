import { NextResponse } from "next/server";
import { applyRoomAction, getRoom, RoomActionPayload } from "@/lib/roomStore";

export const dynamic = "force-dynamic";

export async function GET() {
  const room = await getRoom();
  return NextResponse.json({ room });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as RoomActionPayload;
    if (!body?.action || !body?.clientId) {
      return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
    }
    const { room, error } = await applyRoomAction(body);
    return NextResponse.json({ room, error }, { status: error ? 409 : 200 });
  } catch {
    return NextResponse.json({ error: "Failed to process room action" }, { status: 500 });
  }
}
