import { NextRequest } from "next/server";
import { submitStyleCover } from "@/lib/style-cover";

/**
 * Style Cover: re-sings an APIMart track in a different style.
 *
 * Its own segment rather than a POST on /api/tracks/[id]/cover, because that
 * URI is the cover *image* (GET) and a POST there would mean "replace the art"
 * everywhere else in the app — see /api/releases/[id]/cover.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return submitStyleCover(request, id);
}
