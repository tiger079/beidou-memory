import { Link } from 'react-router-dom';

/** 自部署 404 视图：替代平台 NotFoundRender */
export const NotFoundRender = () => (
  <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6">
    <p className="font-mono text-xs text-muted-foreground">404</p>
    <p className="text-base font-medium text-foreground">页面不存在</p>
    <Link to="/" className="text-sm text-primary underline-offset-4 hover:underline">
      返回控制台首页
    </Link>
  </div>
);
