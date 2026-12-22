export const profileLimits = { name: 80, username: 24, bio: 160, pronouns: 40 } as const;
export const profilePhotoLimit = 1_000_000;
export const profileLength = (value: string) => Array.from(value).length;

export type ClassroomProfile = {
  id: string;
  name: string;
  username?: string | null;
  photo?: string | null;
  bio?: string | null;
  pronouns?: string | null;
  role?: "teacher" | "student";
};

export type Profile = ClassroomProfile & {
  role: "teacher" | "student";
  deleting: boolean;
  shareBio?: boolean;
  sharePronouns?: boolean;
};
