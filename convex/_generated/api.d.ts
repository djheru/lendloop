/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as automation_dispatch from "../automation/dispatch.js";
import type * as automation_http from "../automation/http.js";
import type * as automation_inbound from "../automation/inbound.js";
import type * as automation_maintenance from "../automation/maintenance.js";
import type * as crons from "../crons.js";
import type * as demoNeighbors from "../demoNeighbors.js";
import type * as functions from "../functions.js";
import type * as http from "../http.js";
import type * as lib_signature from "../lib/signature.js";
import type * as lib_webhookUrl from "../lib/webhookUrl.js";
import type * as loans from "../loans.js";
import type * as model_auth from "../model/auth.js";
import type * as model_demoNeighbors from "../model/demoNeighbors.js";
import type * as model_errors from "../model/errors.js";
import type * as model_loans from "../model/loans.js";
import type * as model_notifications from "../model/notifications.js";
import type * as model_pagination from "../model/pagination.js";
import type * as model_rateLimits from "../model/rateLimits.js";
import type * as model_tools from "../model/tools.js";
import type * as seed from "../seed.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  "automation/dispatch": typeof automation_dispatch;
  "automation/http": typeof automation_http;
  "automation/inbound": typeof automation_inbound;
  "automation/maintenance": typeof automation_maintenance;
  crons: typeof crons;
  demoNeighbors: typeof demoNeighbors;
  functions: typeof functions;
  http: typeof http;
  "lib/signature": typeof lib_signature;
  "lib/webhookUrl": typeof lib_webhookUrl;
  loans: typeof loans;
  "model/auth": typeof model_auth;
  "model/demoNeighbors": typeof model_demoNeighbors;
  "model/errors": typeof model_errors;
  "model/loans": typeof model_loans;
  "model/notifications": typeof model_notifications;
  "model/pagination": typeof model_pagination;
  "model/rateLimits": typeof model_rateLimits;
  "model/tools": typeof model_tools;
  seed: typeof seed;
  tools: typeof tools;
  users: typeof users;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
