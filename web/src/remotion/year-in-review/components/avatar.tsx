import { useState } from "react";
import { Img } from "remotion";
import { colors } from "../theme";
import { display } from "./type";

/**
 * A round photo in a white ring, or initials on sun when there's no photo
 * or it won't load (a broken photo never fails the render). The initials
 * are the name's first letter unless given.
 */
export const Avatar = ({
  name,
  photoUrl,
  size,
  initials,
  fill = colors.sun,
}: {
  readonly name: string;
  readonly photoUrl: string | null;
  readonly size: number;
  readonly initials?: string;
  /** Behind the initials; sun unless given. */
  readonly fill?: string;
}) => {
  const [failed, setFailed] = useState(false);
  const letters = initials ?? name[0]?.toUpperCase() ?? "";

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        border: `${Math.round(size * 0.042)}px solid ${colors.paper}`,
        backgroundColor: fill,
        color: colors.forest700,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        boxShadow: "0 12px 28px rgba(0, 0, 0, 0.35)",
        ...display(Math.round(size * (letters.length > 1 ? 0.4 : 0.53))),
      }}
    >
      {photoUrl && !failed ? (
        <Img
          src={photoUrl}
          maxRetries={1}
          onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        letters
      )}
    </div>
  );
};
