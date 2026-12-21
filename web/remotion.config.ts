// Remotion CLI config for the volunteer "Year in mahi" video
// (npm run video:studio / video:render). Not used by Next.js.
import { Config } from "@remotion/cli/config";

Config.setEntryPoint("./src/remotion/index.ts");
// Clear of the Next.js dev servers on 3000 and 3100.
Config.setStudioPort(3200);
// Instagram-friendly output: H.264 MP4 with broadly compatible pixel format.
Config.setCodec("h264");
Config.setPixelFormat("yuv420p");
// x264's own default: the smooth shader backgrounds come out clean and a
// full video is about 11 MB. At 31 they blocked up visibly; 18 looked no
// better for 17 MB. Keep in step with year-in-review-render.server.ts.
Config.setCrf(23);
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(95);
// Music and sound effects only: 128k AAC is plenty, and keeps the MP4 small.
Config.setAudioBitrate("128k");
