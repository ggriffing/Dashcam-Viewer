import { createContext, useContext, type ReactNode } from "react";
import { useAuth as useClerkAuth, useClerk, useUser } from "@clerk/react";

export interface AuthUser {
  id: string;
  username: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { isLoaded: isClerkLoaded, isSignedIn } = useClerkAuth();
  const { isLoaded: isUserLoaded, user: clerkUser } = useUser();
  const { signOut: clerkSignOut } = useClerk();
  const user = isSignedIn && clerkUser
    ? {
        id: clerkUser.id,
        username:
          clerkUser.username ||
          clerkUser.firstName ||
          clerkUser.primaryEmailAddress?.emailAddress.split("@")[0] ||
          "Tesla driver",
      }
    : null;

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading: !isClerkLoaded || !isUserLoaded,
        signOut: () => clerkSignOut({ redirectUrl: "/" }),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}