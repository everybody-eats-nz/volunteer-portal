// Remotion CLI config for the volunteer "Year in mahi" video
// (npm run video:studio / video:render). Not used by Next.js.
import { Config } from "@remotion/cli/config";

Config.setEntryPoint("./src/remotion/index.ts");
// Clear of the Next.js dev servers on 3000 and 3100.
Config.setStudioPort(3200);
// Instagram-friendly output: H.264 MP4 with broadly compatible pixel format.
Config.setCodec("h264");
Config.setPixelFormat("yuv420p");
// The strong film grain is costly to encode: at 31 it (and the type) stays
// crisp and a full video is about 43 MB; 26 made it 82 MB. Keep under 50 MB,
// and in step with year-in-review-render.server.ts.
Config.setCrf(31);
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
// Music and sound effects only: 128k AAC is plenty, and keeps the MP4 small.
Config.setAudioBitrate("128k");
