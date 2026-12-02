// import { z } from "zod";

// export const CustomerUserSchema = z.object({
//   fullName: z.string().min(2, "Full name is required"),
//   email: z.string().email("Invalid email address"),
//   role: z.string().min(1, "Role is required"),
// });

// export const CustomerFormSchema = z.object({
//   name: z.string().min(2, "Customer name is required").max(120, "Max 120 characters"),
//   allowedIps: z.string(),
//   about: z.string(),
//   industry: z.string().min(1, "Industry is required"),
//   contact: z.string().min(1, "Contact is required"),
//   users: z.array(CustomerUserSchema),
// });

// export type CustomerUser = z.infer<typeof CustomerUserSchema>;
// export type CustomerFormData = z.infer<typeof CustomerFormSchema>;

// export const ProjectSchema = z.object({
//   name: z.string().min(2, "Project name is required"),
//   products: z.array(z.string()).min(1, "Select at least one product"),
//   users: z.array(z.string()).min(1, "Select at least one user"),
//   customerEngineers: z.array(z.string()).min(1, "Select at least one customer researcher"),
//   description: z.string().min(10, "Description must be at least 10 characters"),
// });

// export const EnrichProfileSchema = z.object({
//   contactName: z.string().min(1, "Contact name is required"),
//   telephoneNumber: z.string().min(5, "Telephone number is required"),
//   additionalDetail: z.string().optional(),
//   addresses: z.array(z.string()).optional(),
//   address: z.string().min(5, "Address must be at least 5 characters"),
//   projects: z.array(ProjectSchema),
// });

// export const CustomerEditSchema = z.object({
//   name: z.string().min(2, "Customer name is required").max(120, "Max 120 characters"),
//   allowedIps: z.string(),
//   about: z.string(),
//   industry: z.string().min(1, "Industry is required"),
//   contact: z.string().min(1, "Contact is required"),
//   address: z.string().min(5, "Address must be at least 5 characters"),
//   addresses: z.array(z.string()).optional(),
//   contactName: z.string().min(1, "Contact name is required"),
//   telephoneNumber: z.string().min(5, "Telephone number is required"),
//   additionalDetail: z.string().optional(),
// });

// export type Project = z.infer<typeof ProjectSchema>;
// export type EnrichProfileData = z.infer<typeof EnrichProfileSchema>;
// export type CustomerEditData = z.infer<typeof CustomerEditSchema>;
