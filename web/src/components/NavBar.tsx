import { Link } from "@tanstack/react-router";

import { DailyAnkiCount } from "./DailyAnkiCount";
import { GearIcon, ListIcon, SearchIcon } from "./icons";

export default function NavBar({ isPlayer }: { isPlayer: boolean }) {
  return (
    <header
      id="app-header"
      className={`navbar relative z-40 border-b border-base-300 bg-base-100 ${
        isPlayer ? "px-3 sm:px-6" : "px-6"
      }`}
    >
      <Link to="/" className="link link-hover text-lg font-semibold">
        PodSub
      </Link>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        {isPlayer ? <DailyAnkiCount /> : null}
        <nav className={`items-center sm:gap-2 ${isPlayer ? "flex" : "hidden md:flex"}`}>
          <Link
            to="/search"
            search={{ q: "", podcastId: "", page: 0 }}
            className="btn btn-ghost btn-circle btn-sm"
            aria-label="Search transcripts"
            title="Search transcripts"
          >
            <SearchIcon className="h-5 w-5" />
          </Link>
          <Link
            to="/episodes"
            className="btn btn-ghost btn-circle btn-sm"
            aria-label="All episodes"
            title="All episodes"
          >
            <ListIcon className="h-5 w-5" />
          </Link>
          <Link
            to="/settings"
            className="btn btn-ghost btn-circle btn-sm"
            aria-label="Settings"
            title="Settings"
          >
            <GearIcon className="h-5 w-5" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
