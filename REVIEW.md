# Code Review Guidelines

## Frontend (React + TypeScript)
- Component 要有 TypeScript props 型別
- 避免 any 型別
- useEffect 要有正確的 dependency array
- 避免不必要的 re-render（useMemo, useCallback）
- D3.js 操作不要直接改 DOM，用 ref

## Backend (Django)
- API endpoint 要有權限檢查
- QuerySet 避免 N+1（select_related, prefetch_related）
- Serializer 不要暴露敏感欄位
- 自訂 Exception 要有明確 error code

## Security
- 不允許 hardcoded secrets
- CORS 設定要明確
- API 要有 rate limiting
- SQL query 不要用 raw string

## Performance
- 前端 bundle size 注意（lazy load）
- 後端 query 避免全表掃描
- 圖片要壓縮
