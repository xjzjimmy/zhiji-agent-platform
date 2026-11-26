type MainNavRouteVisibility = (
  options: MainNavRouteVisibilityOptions,
) => boolean;

const DATASET_COLLECTION_ROUTES = new Set([
  "create",
  "create-from-pipeline",
  "connect",
]);

export type MainNavRouteConfig = {
  key: string;
  ns?: "navigation" | "contacts";
  href: string;
  active: (pathname: string) => boolean;
  icon: string;
  activeIcon: string;
  visibility: MainNavRouteVisibility;
  feature?: "agentV2" | "contacts" | "marketplace";
} & ({ label: string; labelKey?: never } | { label?: never; labelKey: string });

export type MainNavRouteVisibilityOptions = {
  agentV2Enabled: boolean;
  canViewContacts: boolean;
  contactsEnabled: boolean;
  canViewSkills: boolean;
  isCurrentWorkspaceDatasetOperator: boolean;
  marketplaceEnabled: boolean;
  skillEnabled: boolean;
};

export type DetailSidebarVisibilityOptions = Pick<
  MainNavRouteVisibilityOptions,
  "agentV2Enabled" | "isCurrentWorkspaceDatasetOperator"
>;

const VISIBLE_TO_ALL: MainNavRouteVisibility = () => true;
const SKILL_ENABLED_FOR_WORKSPACE: MainNavRouteVisibility = (options) =>
  options.skillEnabled &&
  options.canViewSkills &&
  !options.isCurrentWorkspaceDatasetOperator;

function isPathUnderRoute(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

// 智己智能体管理平台 · 侧边栏信息架构
// - 知识库恢复展示；联系人已删除（成员信息由工作空间设置维护）
// - 隐藏与本期平台无关的：集成(integrations) 聚合页 / Marketplace
// - 把「工具集」「模型供应商」提升为一级菜单，「接入与凭据」改名「开放接入」
// - 「任务中心」聚合智能体任务、API Key 与调用审计
export const MAIN_NAV_ROUTES = [
  {
    key: "home",
    href: "/",
    label: "首页",
    active: (path: string) => path === "/",
    icon: "i-custom-vender-main-nav-home-v2",
    activeIcon: "i-custom-vender-main-nav-home-v2-active",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "roster",
    href: "/agents",
    label: "Agents",
    active: (path: string) => isPathUnderRoute(path, "/agents"),
    icon: "i-custom-vender-main-nav-agent",
    activeIcon: "i-custom-vender-main-nav-agent-active",
    visibility: VISIBLE_TO_ALL,
    feature: "agentV2",
  },
  {
    key: "apps",
    href: "/apps",
    labelKey: "menus.apps",
    active: (path: string) =>
      isPathUnderRoute(path, "/apps") ||
      isPathUnderRoute(path, "/app") ||
      isPathUnderRoute(path, "/snippets"),
    icon: "i-custom-vender-main-nav-studio-v2",
    activeIcon: "i-custom-vender-main-nav-studio-v2-active",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "datasets",
    href: "/datasets",
    labelKey: "menus.datasets",
    active: (path: string) => isPathUnderRoute(path, "/datasets"),
    icon: "i-custom-vender-main-nav-knowledge-v2",
    activeIcon: "i-custom-vender-main-nav-knowledge-v2-active",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "tools",
    href: "/integrations/tools/mcp",
    label: "工具集",
    active: (path: string) => isPathUnderRoute(path, "/integrations/tools"),
    icon: "i-custom-vender-main-nav-integrations-v2",
    activeIcon: "i-custom-vender-main-nav-integrations-v2-active",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "skills",
    href: "/skills",
    label: "Skills",
    active: (path: string) => isPathUnderRoute(path, "/skills"),
    icon: "i-custom-vender-main-nav-skill",
    activeIcon: "i-custom-vender-main-nav-skill-active",
    visibility: SKILL_ENABLED_FOR_WORKSPACE,
  },
  {
    key: "models",
    href: "/integrations/model-provider",
    label: "模型供应商",
    active: (path: string) =>
      isPathUnderRoute(path, "/integrations/model-provider"),
    icon: "i-ri-cpu-line",
    activeIcon: "i-ri-cpu-fill",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "platform",
    href: "/platform",
    label: "开放接入",
    active: (path: string) => isPathUnderRoute(path, "/platform"),
    icon: "i-custom-vender-main-nav-integrations-v2",
    activeIcon: "i-custom-vender-main-nav-integrations-v2-active",
    visibility: VISIBLE_TO_ALL,
  },
  {
    key: "task-center",
    href: "/task-center",
    label: "任务中心",
    active: (path: string) => isPathUnderRoute(path, "/task-center"),
    icon: "i-ri-task-line",
    activeIcon: "i-ri-task-fill",
    visibility: VISIBLE_TO_ALL,
  },
] as const satisfies readonly MainNavRouteConfig[];

export function isMainNavRouteVisible(
  route: MainNavRouteConfig,
  options: MainNavRouteVisibilityOptions,
) {
  if (route.feature === "agentV2" && !options.agentV2Enabled) return false;

  if (route.feature === "marketplace" && !options.marketplaceEnabled)
    return false;

  if (route.feature === "contacts" && !options.contactsEnabled) return false;

  return route.visibility(options);
}

function isAppDetailPathname(pathname: string) {
  return pathname.startsWith("/app/");
}

function isDatasetDetailPathname(pathname: string) {
  const [section, datasetId, subSection] = pathname.split("/").filter(Boolean);

  if (section !== "datasets" || !datasetId) return false;

  if (DATASET_COLLECTION_ROUTES.has(datasetId)) return false;

  if (datasetId === "new" && subSection === "create") return false;

  return true;
}

function isSkillDetailPathname(pathname: string) {
  const [section, skillId] = pathname.split("/").filter(Boolean);

  return section === "skills" && !!skillId;
}

export function shouldHideMainNavigation(pathname: string) {
  const [section, namespace, knowledgeSpaceId] = pathname
    .split("/")
    .filter(Boolean);

  return (
    (section === "datasets" && namespace === "new" && !!knowledgeSpaceId) ||
    isSkillDetailPathname(pathname)
  );
}

function isAgentDetailPathname(pathname: string) {
  const [section, agentId] = pathname.split("/").filter(Boolean);

  return section === "agents" && !!agentId;
}

function isSnippetDetailPathname(pathname: string) {
  const [section, snippetId] = pathname.split("/").filter(Boolean);

  return section === "snippets" && !!snippetId;
}

export function shouldUseDetailSidebar(
  pathname: string,
  options: DetailSidebarVisibilityOptions,
) {
  if (isDatasetDetailPathname(pathname) || isSnippetDetailPathname(pathname))
    return true;

  if (options.isCurrentWorkspaceDatasetOperator) return false;

  if (isAppDetailPathname(pathname)) return true;

  return options.agentV2Enabled && isAgentDetailPathname(pathname);
}
