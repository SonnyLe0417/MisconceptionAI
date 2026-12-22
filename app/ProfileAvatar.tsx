"use client";

import { useState } from "react";
import type { ClassroomProfile } from "../lib/profile";

export function ProfileAvatar({ profile, room }: { profile: ClassroomProfile; room?: string }) {
  const [failed, setFailed] = useState("");
  const initials = profile.name.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase();
  const url = profile.photo && "/api/learn?" + new URLSearchParams({
    photo: profile.id, v: profile.photo, ...(room ? { room } : {}),
  }).toString();
  return <span className="profile-avatar" aria-hidden="true">
    {url && url !== failed ? <img src={url} alt="" onError={() => setFailed(url)} /> : initials || "?"}
  </span>;
}

export function ProfileSummary({ profile, room }: { profile: ClassroomProfile; room: string }) {
  return <div className="classmate-profile">
    <ProfileAvatar profile={profile} room={room} />
    <div>
      <strong>{profile.name}</strong>
      {profile.username && <div className="profile-handle">@{profile.username}</div>}
      {profile.pronouns && <div>{profile.pronouns}</div>}
      {profile.bio && <p>{profile.bio}</p>}
    </div>
  </div>;
}
