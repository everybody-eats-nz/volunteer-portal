import type { NextAuthOptions } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import AppleProvider from "next-auth/providers/apple";
import {
  createAppleClientSecretSource,
  getAppleWebConfig,
} from "@/lib/apple-auth";
// Facebook login is temporarily disabled — the integration has been broken
// for a while. Keep the import commented so it's a one-line re-enable once the
// Facebook OAuth app is fixed.
// import FacebookProvider, {
//   FacebookProfile,
// } from "next-auth/providers/facebook";
import { prisma } from "@/lib/prisma";
import {
  emailMatches,
  isPlausibleEmail,
  MAX_EMAIL_CANDIDATES,
  normalizeEmail,
} from "@/lib/utils/email";
import bcrypt from "bcrypt";
import { unarchiveUser } from "@/lib/archive-service";
import { ArchiveTriggerSource } from "@/generated/client";
import { verifyPasskeyAuthentication } from "@/lib/passkey-auth";
import { startImpersonation, stopImpersonation } from "@/lib/impersonation";

type AppRole = "ADMIN" | "VOLUNTEER";

// Extend NextAuth types
declare module "next-auth" {
  interface User {
    role?: AppRole;
    phone?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    emailVerified?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: AppRole;
    phone?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    emailVerified?: boolean;
    impersonating?: {
      adminId: string;
      adminEmail: string;
      adminName: string | null;
    };
  }
}

type TokenWithProfile = JWT & {
  role?: AppRole;
  phone?: string;
  firstName?: string;
  lastName?: string;
  emailVerified?: boolean;
};

type SessionUserWithProfile = {
  id?: string;
  role?: AppRole;
  phone?: string;
  firstName?: string;
  lastName?: string;
  emailVerified?: boolean;
};

// Only offered where the Apple Developer credentials are configured.
const appleConfig = getAppleWebConfig();
const getAppleSecret = appleConfig
  ? createAppleClientSecretSource(appleConfig)
  : () => "";

// Apple returns to us with a cross-site form POST (response_mode=form_post),
// and browsers don't send SameSite=Lax cookies on those, so the PKCE verifier
// cookie would be missing and the callback would fail. It has to be
// SameSite=None, which in turn requires Secure (https only). The callbackUrl
// cookie needs the same, or people land on the home page instead of the page
// they started from. Apple's flow only uses PKCE (no state or nonce), so no
// other cookie is read on the callback.
const useSecureCookies = (process.env.NEXTAUTH_URL ?? "").startsWith("https://");
const appleCookies: NextAuthOptions["cookies"] =
  appleConfig && useSecureCookies
    ? {
        pkceCodeVerifier: {
          name: "__Secure-next-auth.pkce.code_verifier",
          options: {
            httpOnly: true,
            sameSite: "none",
            path: "/",
            secure: true,
            maxAge: 60 * 15,
          },
        },
        callbackUrl: {
          name: "__Secure-next-auth.callback-url",
          options: {
            httpOnly: true,
            sameSite: "none",
            path: "/",
            secure: true,
          },
        },
      }
    : undefined;

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  cookies: appleCookies,
  providers: [
    // OAuth Providers
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      profile(profile) {
        return {
          id: profile.sub,
          name: profile.name,
          email: profile.email,
          // Request higher quality image (400x400 instead of default ~96x96)
          image:
            profile.picture?.replace(/=s\d+-c$/, "=s400-c") || profile.picture,
        };
      },
    }),
    // Sign in with Apple. Apple only sends the person's name on their very
    // first authorisation, and NextAuth doesn't pass it through, so new Apple
    // accounts arrive without a name and complete it on the profile page,
    // the same as any OAuth account missing details.
    ...(appleConfig
      ? [
          AppleProvider({
            clientId: appleConfig.clientId,
            // NextAuth merges provider options on every request, so this
            // getter keeps the secret fresh in a long-running process.
            get clientSecret() {
              return getAppleSecret();
            },
          }),
        ]
      : []),
    // Facebook login disabled (broken integration). Re-enable this block and
    // the import above once the Facebook OAuth app is working again. Removing
    // it here hides "Continue with Facebook" from the login and register
    // screens, since they all derive providers from this list.
    // FacebookProvider({
    //   clientId: process.env.FACEBOOK_CLIENT_ID!,
    //   clientSecret: process.env.FACEBOOK_CLIENT_SECRET!,
    //   // Request highest quality profile picture (800x800)
    //   profileUrl:
    //     "https://graph.facebook.com/me?fields=id,name,email,picture.width(800).height(800)",
    //   profile(profile: FacebookProfile) {
    //     return {
    //       id: profile.id,
    //       name: profile.name,
    //       email: profile.email,
    //       image: profile.picture?.data?.url,
    //     };
    //   },
    // }),

    // Credentials Provider
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        reactivate: { label: "Reactivate", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;
        if (!isPlausibleEmail(credentials.email)) return null;
        // Stored emails are mixed-case (see normalizeEmail), so match
        // case-insensitively. In the rare case two accounts differ only by
        // casing, the password decides which one is signing in.
        const candidates = await prisma.user.findMany({
          where: emailMatches(credentials.email),
          orderBy: { createdAt: "asc" },
          take: MAX_EMAIL_CANDIDATES,
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            phone: true,
            firstName: true,
            lastName: true,
            hashedPassword: true,
            emailVerified: true,
            archivedAt: true,
          },
        });
        let user: (typeof candidates)[number] | null = null;
        for (const candidate of candidates) {
          // OAuth-only accounts have an empty hash and can't use a password.
          if (!candidate.hashedPassword) continue;
          if (await bcrypt.compare(credentials.password, candidate.hashedPassword)) {
            user = candidate;
            break;
          }
        }
        if (!user) return null;

        if (user.archivedAt) {
          if (credentials.reactivate === "true") {
            await unarchiveUser({
              userId: user.id,
              triggerSource: ArchiveTriggerSource.SELF_REACTIVATION,
              actorId: user.id,
            });
          } else {
            throw new Error("AccountArchived");
          }
        }

        // Allow all authenticated users to sign in, including unverified ones
        // Email verification will be checked at the application level
        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          phone: user.phone,
          firstName: user.firstName,
          lastName: user.lastName,
          emailVerified: user.emailVerified,
        };
      },
    }),

    // Passkey Provider
    Credentials({
      id: "passkey",
      name: "Passkey",
      credentials: {
        authenticationResponse: { label: "Authentication Response", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.authenticationResponse) return null;

        try {
          const response = JSON.parse(credentials.authenticationResponse);

          // Verify in-process. Do NOT fetch our own public URL here — in
          // production the server can't reliably route back to its own
          // hostname, which times out the whole passkey login.
          const result = await verifyPasskeyAuthentication(response);

          if (!result.verified) {
            console.error("Passkey verification failed:", result.error);
            return null;
          }

          const { user } = result;
          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            phone: user.phone,
            firstName: user.firstName,
            lastName: user.lastName,
            emailVerified: user.emailVerified,
          };
        } catch (error) {
          console.error("Passkey authentication error:", error);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account }) {
      // Handle OAuth sign-in
      if (account?.provider !== "credentials" && user?.email) {
        try {
          // Check if user already exists (case-insensitively — stored
          // emails are mixed-case)
          let existingUser = await prisma.user.findFirst({
            where: emailMatches(user.email),
            orderBy: { createdAt: "asc" },
          });

          if (!existingUser) {
            // Create new user for OAuth sign-in
            const nameParts = user.name?.split(" ") || [];
            const firstName = nameParts[0] || "";
            const lastName = nameParts.slice(1).join(" ") || "";

            existingUser = await prisma.user.create({
              data: {
                email: normalizeEmail(user.email),
                name: user.name || "",
                firstName,
                lastName,
                role: "VOLUNTEER", // Default role for OAuth users
                profilePhotoUrl: user.image || null,
                // OAuth users don't need a password
                hashedPassword: "",
                // OAuth providers (Google, Facebook) verify emails, so trust them
                emailVerified: true,
                // Set default agreement acceptance for OAuth users
                volunteerAgreementAccepted: false, // They'll need to complete profile
                healthSafetyPolicyAccepted: false,
              },
            });
          } else {
            // Update existing user's profile photo and email verification if from OAuth
            const updateData: { profilePhotoUrl?: string; emailVerified?: boolean } = {};

            if (user.image && !existingUser.profilePhotoUrl) {
              updateData.profilePhotoUrl = user.image;
            }

            // OAuth providers verify emails, so mark as verified if not already
            if (!existingUser.emailVerified) {
              updateData.emailVerified = true;
            }

            if (Object.keys(updateData).length > 0) {
              await prisma.user.update({
                where: { id: existingUser.id },
                data: updateData,
              });
              existingUser.emailVerified = updateData.emailVerified ?? existingUser.emailVerified;
            }

            // Auto-reactivate archived users who re-authenticate via OAuth —
            // having proved identity through the provider is sufficient.
            if (existingUser.archivedAt) {
              await unarchiveUser({
                userId: existingUser.id,
                triggerSource: ArchiveTriggerSource.SELF_REACTIVATION,
                actorId: existingUser.id,
              });
              existingUser.archivedAt = null;
            }
          }

          // Update the user object with database info for the session
          user.id = existingUser.id;
          user.role = existingUser.role;
          user.phone = existingUser.phone;
          user.firstName = existingUser.firstName;
          user.lastName = existingUser.lastName;
          user.emailVerified = existingUser.emailVerified;
        } catch (error) {
          console.error("Error handling OAuth sign-in:", error);
          return false;
        }
      }
      return true;
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.role = user.role;
        token.phone = user.phone;
        token.firstName = user.firstName;
        token.lastName = user.lastName;
        token.emailVerified = Boolean(user.emailVerified);
      }

      // Handle session updates (like profile changes or impersonation)
      if (trigger === "update" && session) {
        // The update payload is whatever the browser posted to
        // /api/auth/session, so impersonation never takes an identity or a
        // role from it - see src/lib/impersonation.ts.
        if (session.startImpersonation) {
          await startImpersonation(token, session.startImpersonation);
        } else if (session.stopImpersonation) {
          await stopImpersonation(token);
        } else {
          // Normal profile update: refresh the token from the database
          const userId = token.sub;
          const dbUser = await prisma.user.findUnique({
            where: { id: userId },
            select: {
              name: true,
              phone: true,
              role: true,
              firstName: true,
              lastName: true,
              emailVerified: true,
            },
          });
          if (dbUser) {
            token.name = dbUser.name;
            token.phone = dbUser.phone || undefined;
            token.role = dbUser.role;
            token.firstName = dbUser.firstName || undefined;
            token.lastName = dbUser.lastName || undefined;
            token.emailVerified = dbUser.emailVerified || false;
          }
        }
      }

      return token;
    },
    async session({ session, token }) {
      const t = token as TokenWithProfile & { sub?: string };
      const s = session;
      if (s.user) {
        const u = s.user as SessionUserWithProfile;
        u.id = t.sub;
        u.role = t.role;
        u.phone = t.phone;
        u.firstName = t.firstName;
        u.lastName = t.lastName;
        u.emailVerified = t.emailVerified;
      }
      // Pass impersonation data to session
      if (t.impersonating) {
        s.impersonating = t.impersonating;
      }
      return s;
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
};
