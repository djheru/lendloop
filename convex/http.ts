import { httpRouter } from "convex/server";
import { overdueLoans, reportError, reportNotification } from "./automation/http";

/**
 * Every HTTP route of the deployment. All three routes belong to the n8n
 * integration and all three verify an HMAC signature before they do anything.
 */
const http = httpRouter();

http.route({ path: "/automation/v1/overdue-loans", method: "GET", handler: overdueLoans });
http.route({ path: "/automation/v1/notifications", method: "POST", handler: reportNotification });
http.route({ path: "/automation/v1/errors", method: "POST", handler: reportError });

export default http;
