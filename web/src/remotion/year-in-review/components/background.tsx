import { type AcidSquaresStyle, AcidSquares } from "./acid-squares";
import { type AuroraStyle, Aurora } from "./aurora";
import { type GradientWavesStyle, GradientWaves } from "./gradient-waves";
import { type HeatwaveStyle, Heatwave } from "./heatwave";
import { type LightfallStyle, Lightfall } from "./lightfall";
import { type LightTunnelStyle, LightTunnel } from "./light-tunnel";
import { type LineSpiralStyle, LineSpiral } from "./line-spiral";
import { type LiquidEtherStyle, LiquidEther } from "./liquid-ether";

/**
 * A scene's moving background: one of the shader backgrounds adapted from
 * React Bits, each pulsing on the beat. Scenes mix them so the video keeps
 * changing texture, after Spotify Wrapped 2026.
 */
export type Background =
  | ({ readonly kind: "heatwave" } & HeatwaveStyle)
  | ({ readonly kind: "spiral" } & LineSpiralStyle)
  | ({ readonly kind: "tunnel" } & LightTunnelStyle)
  | ({ readonly kind: "waves" } & GradientWavesStyle)
  | ({ readonly kind: "lightfall" } & LightfallStyle)
  | ({ readonly kind: "liquid" } & LiquidEtherStyle)
  | ({ readonly kind: "squares" } & AcidSquaresStyle)
  | ({ readonly kind: "aurora" } & AuroraStyle);

export const SceneBackground = ({
  background,
}: {
  readonly background: Background;
}) => {
  switch (background.kind) {
    case "heatwave":
      return <Heatwave style={background} />;
    case "spiral":
      return <LineSpiral style={background} />;
    case "tunnel":
      return <LightTunnel style={background} />;
    case "waves":
      return <GradientWaves style={background} />;
    case "lightfall":
      return <Lightfall style={background} />;
    case "liquid":
      return <LiquidEther style={background} />;
    case "squares":
      return <AcidSquares style={background} />;
    case "aurora":
      return <Aurora style={background} />;
  }
};
