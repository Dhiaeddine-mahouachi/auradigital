import { deliverPublicationAlerts } from './auramenu-monitoring.js';
import { pruneMenuAnalytics } from './auramenu-analytics.js';
import { translateSiteCopy } from './site-translation.js';
import { handleBusinessHub } from './business-hub.js';
import { handleCustomerIdentity } from './customer-identity.js';
import { handleAuraMenuConnect } from './auramenu-connect.js';
import { handleAuraMenuAuth } from './auramenu-auth.js';
import { handleGlobalPricing } from './global-pricing.js';
import { handleShop } from './shop.ts';
import { deliverRequestEmails } from "./request-delivery.js";
import { handleWeddings } from './weddings.js';
import { requestPolicy, secureResponse, errorResponse } from './security-policy.js';
import app from './worker.js';
import { handleAuraMenuDashboard } from './auramenu-dashboard.js';
import { handleAuraPopsAdmin } from './aurapops-admin.js';
import { handleAdminWorkspace } from './admin-workspace.js';
import { handleOperations } from './operations-center.js';
import { serveEmployeePortal } from './employee-portal.js';
import { serveAdditionalEmployeePortal } from './employee-portals.js';
import { serveManagedEmployeePortal, handleManagedEmployeeApi, handleManagedEmployeeAdmin } from './managed-employees.js';
import { permanentSeoRedirect, serveSeoAsset } from './seo.js';
import { handleAiEmployee, cleanupAiData } from './ai-employee.js';
import { handleCrm } from './crm.js';

const router = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === 'auradigital.ink' || url.hostname === 'www.auradigital.ink') {
      url.hostname = 'auradigitalworks.com';
      return Response.redirect(url.toString(), 301);
    }
    if (url.hostname === 'www.auradigitalworks.com') {
      url.hostname = 'auradigitalworks.com';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === '/api/site-translation') return translateSiteCopy(request, env, ctx);

    if (env.GROWTH_OS_ENABLED === 'true' || env.CUSTOMER_IDENTITY_ENABLED === 'true') {
      const menuAuthResponse = await handleAuraMenuAuth(request, env);
      if (menuAuthResponse) return menuAuthResponse;
      const menuAccountResponse = await handleAuraMenuConnect(request, env);
      if (menuAccountResponse) return menuAccountResponse;
      const identityResponse = await handleCustomerIdentity(request, env);
      if (identityResponse) return identityResponse;
    }
    if (env.GROWTH_OS_ENABLED === 'true' || (env.CUSTOMER_IDENTITY_ENABLED === 'true' && ['/hub/reset','/hub/verify','/hub/forgot','/hub/confirm-email','/hub/app.js','/hub/hub.css'].includes(url.pathname))) {
      const hubResponse = await handleBusinessHub(request, env);
      if (hubResponse) return hubResponse;
    } else if (url.pathname === '/hub' || url.pathname.startsWith('/hub/') || url.pathname.startsWith('/api/hub/')) {
      return new Response('Business Hub is not enabled in this environment.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }

    const shopResponse = await handleShop(request, env);
    if (shopResponse) return shopResponse;
    const pricingResponse = await handleGlobalPricing(request,env);
    if(pricingResponse) return pricingResponse;
    const aiResponse = await handleAiEmployee(request, env, ctx);
    if (aiResponse) return aiResponse;
    const weddingResponse = await handleWeddings(request, env);
    if (weddingResponse) return weddingResponse;
    if (/^\/weddings\/i\/[a-f0-9-]+$/.test(url.pathname) && ['GET','HEAD'].includes(request.method)) {
      const asset = await env.ASSETS.fetch(new Request(new URL('/weddings/signature.html', url), request));
      const headers = new Headers(asset.headers);
      headers.set('X-Robots-Tag','noindex, nofollow');
      headers.set('Cache-Control','private, no-store');
      return new Response(asset.body,{status:asset.status,headers});
    }

    if (url.pathname.startsWith('/weddings/') && (request.method === 'GET' || request.method === 'HEAD')) {
      return env.ASSETS.fetch(new Request(url, request));
    }

    if ((url.pathname === '/restaurants/dashboard' || url.pathname === '/restaurants/dashboard/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const assetUrl = new URL('/restaurants/dashboard/index.html', url);
      return env.ASSETS.fetch(new Request(assetUrl, request));
    }

    const seoRedirect = permanentSeoRedirect(request);
    if (seoRedirect) return seoRedirect;

    const managedPortalResponse = await serveManagedEmployeePortal(request, env);
    if (managedPortalResponse) return managedPortalResponse;
    const managedApiResponse = await handleManagedEmployeeApi(request, env);
    if (managedApiResponse) return managedApiResponse;
    const managedAdminResponse = await handleManagedEmployeeAdmin(request, env);
    if (managedAdminResponse) return managedAdminResponse;
    const opsResponse = await handleOperations(request,env);
    if (opsResponse) return opsResponse;

    const additionalEmployeeResponse = await serveAdditionalEmployeePortal(request, env);
    if (additionalEmployeeResponse) return additionalEmployeeResponse;
    const employeePortalResponse = await serveEmployeePortal(request, env);
    if (employeePortalResponse) return employeePortalResponse;

    const crmResponse = await handleCrm(request, env);
    if (crmResponse) return crmResponse;
    const auraPopsAdminResponse = await handleAuraPopsAdmin(request, env);
    if (auraPopsAdminResponse) return auraPopsAdminResponse;
    const workspaceResponse = await handleAdminWorkspace(request, env);
    if (workspaceResponse) return workspaceResponse;
    const dashboardResponse = await handleAuraMenuDashboard(request, env, ctx);
    if (dashboardResponse) return dashboardResponse;

    const seoAssetResponse = await serveSeoAsset(request, env);
    if (seoAssetResponse) return seoAssetResponse;

    return app.fetch(request, env, ctx);
  },
};

export default {
  async scheduled(controller, env, ctx) {
    if (controller.cron === "0 3 * * *") {
      ctx.waitUntil(cleanupAiData(env));
      ctx.waitUntil(pruneMenuAnalytics(env));
    }
    ctx.waitUntil(deliverRequestEmails(env));
    ctx.waitUntil(deliverPublicationAlerts(env).catch(() => console.error('AuraMenu alert check failed')));
  },
  async fetch(request, env, ctx) {
    try {
      const rejection = await requestPolicy(request, env);
      return secureResponse(rejection || await router.fetch(request, env, ctx), request, env, ctx);
    } catch (error) {
      return secureResponse(errorResponse(error, request, env, ctx), request, env, ctx);
    }
  }
};
