import { cn } from '@langgenius/dify-ui/cn'
import { MAIN_NAV_APP_CARD_GRID_CLASS_NAME } from '@/app/components/main-nav/app-card-grid'

export const APP_LIST_SEARCH_DEBOUNCE_MS = 500
export const APP_LIST_GRID_CLASS_NAME = cn(
  'gap-3 px-4 pt-2 sm:px-8',
  MAIN_NAV_APP_CARD_GRID_CLASS_NAME,
)
