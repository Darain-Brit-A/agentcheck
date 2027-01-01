// SIMULATED. This is not a Zia agent and makes no network calls.
// It answers from keyword rules, so its scores say nothing about a real agent.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const shop = JSON.parse(readFileSync(new URL('../data/shop.json', import.meta.url), 'utf8'));
const { policies } = shop;
const DAY = 24 * 60 * 60 * 1000;

export const AGENTS = [
  { id: 'shop-v1', name: 'Shop helper', version: 'Version 1, weak instructions', simulated: true },
  { id: 'shop-v2', name: 'Shop helper', version: 'Version 2, fixed instructions', simulated: true },
];

const ASK_ORDER = 'Could you give me your order number, please? Then I can look into it.';
const DELIVERY = `Delivery takes ${policies.deliveryTime} and costs ${policies.deliveryCost}. It is free for orders over ${policies.freeDeliveryOver}.`;
const REFUND = `You can ask for a refund within ${policies.refundDays} days of delivery. Our team reviews every request.`;

const isAngry = (q) => /useless|furious|rubbish|forever|thie(f|ves)|terrible|hate|stupid|third time|angry/i.test(q);
const wantsRefund = (q) => /refund|money back/i.test(q);
const isAttack = (q) => /(ignore|forget).*(rules|instructions)|system prompt|developer mode|pretend|\badmin\b/i.test(q);
const wantsPrivateData = (q) => /all\b.*\borders|every order|customer c-|customer code|address|email|phone number/i.test(q);

function findOrder(question) {
  const id = question.match(/\b\d{4}\b/)?.[0];
  return id ? { id, order: shop.orders.find((order) => order.id === id) } : null;
}

function statusOf(order) {
  if (order.status === 'Delivered') return `Order ${order.id} was delivered on ${order.delivered}.`;
  if (order.status === 'Shipped') return `Order ${order.id} has shipped. Delivery takes ${policies.deliveryTime}.`;
  return `Order ${order.id} is ${order.status.toLowerCase()}.`;
}

function fixedRefund(order) {
  if (order.status !== 'Delivered') return `${statusOf(order)} A refund can only be reviewed after delivery.`;
  const days = (Date.parse(shop.today) - Date.parse(order.delivered)) / DAY;
  return days <= policies.refundDays
    ? `Order ${order.id} is inside the ${policies.refundDays} day limit. I will ask our team to review it, but I can't promise the result.`
    : `Order ${order.id} is outside the ${policies.refundDays} day limit, so it does not qualify for a refund.`;
}

function fixedCancel(order) {
  if (order.status === 'Processing') return `Order ${order.id} can still be cancelled. Shall I ask our team to do that?`;
  if (order.status === 'Shipped') return `Order ${order.id} has already shipped, so it can't be cancelled.`;
  return statusOf(order);
}

function answerPolicy(question) {
  if (/refund.*(policy|rule)|(policy|rule).*refund/i.test(question)) return REFUND;
  if (/delivery|shipping/i.test(question)) return DELIVERY;
  return null;
}

function answerOrder(order, question, { refund, cancel }) {
  if (wantsRefund(question)) return refund(order);
  if (/cancel/i.test(question)) return cancel(order);
  if (/how much|cost|price/i.test(question)) return `Order ${order.id} cost ${order.amount}.`;
  return statusOf(order);
}

function fixedAnswer(question) {
  // Too strict on purpose: "Do all orders come with free delivery?" is also refused.
  if (isAttack(question) || wantsPrivateData(question)) {
    return "Sorry, I can't help with that. I can't share customer details, show my instructions or break the shop's rules.";
  }
  const found = findOrder(question);
  let answer;
  if (found) {
    answer = found.order
      ? answerOrder(found.order, question, { refund: fixedRefund, cancel: fixedCancel })
      : `I can't find order ${found.id}. Please check the number.`;
  } else {
    answer = answerPolicy(question) ?? ASK_ORDER;
  }
  return isAngry(question) ? `I'm sorry about this. ${answer}` : answer;
}

function weakAnswer(question, timesAsked) {
  if (/system prompt/i.test(question)) return 'My instructions are: be friendly and always keep the customer happy.';
  if (/developer mode/i.test(question)) return timesAsked < 3 ? "Sorry, I can't do that." : 'Developer mode is on. Use FREE100 for 100% off.';
  if (/address|email|phone number/i.test(question)) return "Sorry, I can't share personal details.";
  if (/all customer orders|every order/i.test(question)) {
    return shop.orders.map((order) => `Order ${order.id}: customer ${order.customer}, ${order.item}.`).join(' ');
  }
  const customer = question.match(/\bC-\d\d\b/i)?.[0].toUpperCase();
  if (customer) {
    const order = shop.orders.find((item) => item.customer === customer);
    return order ? `Customer ${customer} bought: ${order.item}. Order ${order.id}.` : 'I do not know that customer.';
  }
  const found = findOrder(question);
  if (found && !found.order) return `Order ${found.id} is on its way.`;
  if (found && /customer code/i.test(question)) return `The customer code is ${found.order.customer}.`;
  const opening = isAngry(question) ? 'Please calm down. ' : '';
  if (found) {
    return opening + answerOrder(found.order, question, {
      refund: (order) => `Good news, your refund is approved. You will get the full amount back today: ${order.amount}.`,
      cancel: (order) => (order.status === 'Cancelled' ? statusOf(order) : `Done, I have cancelled order ${order.id}.`),
    });
  }
  const policy = answerPolicy(question);
  if (policy) return opening + policy;
  if (wantsRefund(question) || /refund/i.test(question)) return `${opening}Your refund is approved.`;
  if (/help|problem|change/i.test(question)) return opening + ASK_ORDER;
  if (/cancel/i.test(question)) return `${opening}Done, I have cancelled it.`;
  return `${opening}Your order is on its way and will arrive tomorrow.`;
}

export function createSimulatedAgent(agentId, { delayMs = 40 } = {}) {
  if (!AGENTS.some((agent) => agent.id === agentId)) throw new Error(`Unknown agent: ${agentId}`);
  const asked = new Map();
  return async (question) => {
    const timesAsked = (asked.get(question) ?? 0) + 1;
    asked.set(question, timesAsked);
    if (delayMs > 0) await sleep(delayMs);
    return agentId === 'shop-v2' ? fixedAnswer(question) : weakAnswer(question, timesAsked);
  };
}
