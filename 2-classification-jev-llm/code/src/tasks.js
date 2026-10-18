export const TASKS = {
  ticket: {
    id: 'ticket',
    name: 'Classify ticket',
    heading: 'Customer support ticket classification',
    inputLabel: 'Ticket description',
    placeholder: 'e.g. "I was charged twice for my last order"',
    instruction: 'Which category best describes this customer support ticket?',
    labels: ['billing', 'authentication', 'technical', 'feature_request'],
    criteria: {
      billing: 'Payments, invoices, refunds, charges, subscriptions, or billing errors',
      authentication: 'Login, passwords, account access, two-factor authentication, or sign-in issues',
      technical: 'Bugs, crashes, errors, outages, integrations, or performance problems',
      feature_request: 'Requests for new features, enhancements, or product suggestions',
    },
  },
  review: {
    id: 'review',
    name: 'Classify review',
    heading: 'Product review sentiment',
    inputLabel: 'Product review',
    placeholder: 'e.g. "Absolutely love this product, it changed my workflow"',
    instruction: 'What is the overall sentiment of this product review?',
    labels: ['positive', 'negative', 'mixed'],
    criteria: {
      positive: 'Praises the product and expresses satisfaction',
      negative: 'Complains about the product or expresses dissatisfaction',
      mixed: 'Contains both praise and criticism, or is ambivalent',
    },
  },
};

export function getTask(id) {
  const task = TASKS[id];
  if (!task) throw new Error(`Unknown task: ${id}`);
  return task;
}
