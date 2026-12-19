export type DrawerChat = {
  id: string;
  title: string;
  is_saved: boolean;
  project_id: string | null;
};

export function drawerHistory(
  chats: readonly DrawerChat[],
  projects: readonly { id: string }[],
  selectedProject: string,
  query: string,
  untitled: string,
) {
  // A project can disappear during a sync while the drawer is closed.
  const projectId = projects.some((p) => p.id === selectedProject) ? selectedProject : "";
  const needle = query.trim().toLowerCase();
  const matches = chats.filter(
    (chat) =>
      (!projectId || chat.project_id === projectId) &&
      (!needle || (chat.title || untitled).toLowerCase().includes(needle)),
  );
  return { matches, projectId, filtered: Boolean(projectId || needle) };
}
