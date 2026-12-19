import { FastifyInstance } from "fastify";
import { authController } from "./auth.controller.js";
import { authenticate } from "../../middleware/authenticate.js";

export async function authRoutes(fastify: FastifyInstance) {
  fastify.post(
    "/register",
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 hour",
        },
      },
      schema: {
        tags: ["Authentication"],
        summary: "Tenant public self-registration",
        description: "Register a new tenant company and company owner (always provisioned on TRIAL plan)",
      },
    },
    authController.register.bind(authController)
  );

  fastify.post(
    "/login",
    {
      schema: {
        tags: ["Authentication"],
        summary: "User login and JWT token issue",
        description: "Authenticate using email and password to receive JWT session token.",
      },
    },
    authController.login.bind(authController)
  );

  fastify.get(
    "/me",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Authentication"],
        summary: "Get current authenticated user profile",
        security: [{ bearerAuth: [] }],
      },
    },
    authController.me.bind(authController)
  );

  fastify.get(
    "/me/entitlements",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Authentication"],
        summary: "Get current tenant module entitlements & subscription status",
        security: [{ bearerAuth: [] }],
      },
    },
    authController.getEntitlements.bind(authController)
  );

  fastify.post(
    "/sign-off",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Authentication"],
        summary: "21 CFR Part 11 Electronic Digital Signature Verification",
        description: "Validates user's secret digital PIN for electronic batch record signing.",
        security: [{ bearerAuth: [] }],
      },
    },
    authController.digitalSignOff.bind(authController)
  );

  fastify.post(
    "/signature-pin",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Authentication"],
        summary: "Set or change own e-signature PIN (requires current password)",
        security: [{ bearerAuth: [] }],
      },
    },
    authController.setSignaturePin.bind(authController)
  );

  fastify.put(
    "/me/signature-pin",
    {
      preHandler: [authenticate],
      schema: {
        tags: ["Authentication"],
        summary: "Set or change own e-signature PIN (requires current password)",
        security: [{ bearerAuth: [] }],
      },
    },
    authController.setSignaturePin.bind(authController)
  );

  fastify.post(
    "/forgot-password",
    {
      schema: {
        tags: ["Authentication"],
        summary: "Request password reset link via mail adapter",
      },
    },
    authController.forgotPassword.bind(authController)
  );

  fastify.post(
    "/reset-password",
    {
      schema: {
        tags: ["Authentication"],
        summary: "Complete password reset with single-use token",
      },
    },
    authController.resetPassword.bind(authController)
  );

  fastify.post(
    "/reset-pin",
    {
      schema: {
        tags: ["Authentication"],
        summary: "Complete e-signature PIN reset with single-use token",
      },
    },
    authController.resetPin.bind(authController)
  );

  fastify.post(
    "/accept-invite",
    {
      schema: {
        tags: ["Authentication"],
        summary: "Accept user invitation with expiring token and set password",
      },
    },
    authController.acceptInvite.bind(authController)
  );

  fastify.post(
    "/logout",
    {
      schema: {
        tags: ["Authentication"],
        summary: "Logout user session",
      },
    },
    authController.logout.bind(authController)
  );
}
