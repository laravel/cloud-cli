---
agent:
  instructions: Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.
  endpoint: https://cloud.laravel.com/docs/.well-known/search?q={query}
  method: GET
  documentation: https://developers.cloudflare.com/ai-search/how-to/search-for-agents/
---

> ## Documentation Index
>
> Fetch the complete documentation index at: https://cloud.laravel.com/docs/llms.txt
> Use this file to discover all available pages before exploring further.

# Managed Queues

> Process Laravel Rust, Laravel Go, Laravel PHP, Symfony, and Rails jobs with fully managed queues.

## Introduction

Background jobs allow your application to defer slow or expensive work, such as sending email, generating PDFs, calling external APIs, or processing media, so that it can respond to web requests quickly.

Managed queues are available for Laravel Rust, Laravel Go, Laravel PHP, Symfony, and Rails applications. To run custom background processes on any supported runtime, see [Workers](https://cloud.laravel.com/docs/workers.md).

Managed queues isolate background jobs from your web traffic and run them on dedicated workers that scale with the work waiting to be processed. Flex workers scale to zero when idle, so you pay for compute only while jobs run. The Queues dashboard provides metrics, failed-job visibility, and retry controls.

## Managed queues vs. workers

Managed queues are the preferred choice for all new and existing Laravel Rust, Laravel Go, Laravel PHP, Symfony, and Rails applications. Laravel Cloud provisions and operates the queue infrastructure, so you do not need to manage queue workers or drivers yourself.

Use [Workers](https://cloud.laravel.com/docs/workers.md) when your application needs a custom long-running process or must continue using a self-managed queue driver, such as Redis or a database queue. Workers are available for every supported runtime, but you configure the command, process count, autoscaling, and operational behavior yourself.

## Managed queues

Each managed queue has its own worker pool, memory allocation, and autoscaling range. Laravel Cloud provisions each queue in its environment's region.

![A managed queue being created](https://mintcdn.com/cloud/jKtNndEJSNESlieA/images/managed-queue-create-dropdown.png?fit=max&auto=format&n=jKtNndEJSNESlieA&q=85&s=fff820a3e08b62f738f271425895aaad)

The number of queues available is based on your plan and applies to each environment:

| Plan       | Managed queues per environment |
| ---------- | ------------------------------ |
| Starter    | 1                              |
| Growth     | 10                             |
| Business   | 50                             |
| Enterprise | 50                             |

Business and Enterprise organizations that need more queues per environment may [contact support](https://cloud.laravel.com/docs/support.md) to raise this limit.

If you are on the Growth plan and need more queues per environment, [contact support](https://cloud.laravel.com/docs/support.md) to [request a higher limit](https://cloud.laravel.com/docs/pricing.md#raising-plan-limits).

> [!TIP]
>
> A single queue is sufficient for most applications. Create separate queues when workloads need different memory allocations or autoscaling ranges.

## Configure managed queues

### Creating a managed queue

Open your environment, click **Add compute** on the canvas toolbar, then **Managed queue**. Provide a queue name, choose its [queue type](#queue-types), memory allocation, and [worker autoscaling range](#worker-autoscaling), then deploy the environment.

Once deployed, Laravel Cloud creates the queue, configures access from your application, and starts its worker pool. Queue names may contain letters, numbers, hyphens, and underscores. Names must be 39 characters or fewer, including the `.fifo` suffix for FIFO queues.

Each managed queue handles one queue name. The first queue you create becomes the environment's default queue. To change the default queue, select **Set as default** from a queue's canvas menu.

### Queue types

Each managed queue is either a standard queue or a FIFO queue. You choose the type when creating the queue and cannot change it afterward.

**Standard queues** provide at-least-once delivery with best-effort ordering and support per-job delays of up to 15 minutes. They are the right choice for most workloads.

**FIFO queues** deliver jobs in dispatch order and deduplicate jobs on arrival. They suit order-sensitive workloads such as payment processing and ledger updates. FIFO queues do not support per-job delays and have a small operations premium.

Laravel Cloud appends `.fifo` to every FIFO queue name. For example, a queue named `orders` becomes `orders.fifo`. A standard `orders` queue and a FIFO `orders.fifo` queue may exist in the same environment.

### Compute classes

Every managed queue runs on either the Flex or Pro compute class:

|               | Flex                              | Pro                                 |
| ------------- | --------------------------------- | ----------------------------------- |
| Scaling floor | Scales to zero                    | Always on, with at least one worker |
| Memory sizes  | 256 MiB to 2 GiB                  | 256 MiB to 8 GiB                    |
| vCPU          | Up to 1                           | Up to 4                             |
| Job runtime   | Up to 90 seconds                  | No fixed limit                      |
| Price         | Starts at \$0.00000152 per second | Starts at \$0.00000183 per second   |

Pro sizes cost 20% more than the equivalent Flex size. Flex is the default and works well for spiky or idle-heavy workloads. Pro is appropriate for steady throughput and for jobs that exceed Flex's runtime or memory limits. Pro is available on the Growth, Business, and Enterprise plans. Enterprise customers on [Private Cloud](https://cloud.laravel.com/docs/private-cloud.md) can use dedicated Pro sizes up to 16 GiB.

### Memory allocation

Each managed queue worker runs on an instance with configurable memory, and CPU scales proportionally with the selected size. The default, **256 MiB**, is sufficient for typical jobs such as sending email, processing webhooks, updating records, and light data transformation.

| Plan       | Flex             | Pro               |
| ---------- | ---------------- | ----------------- |
| Starter    | 256 MiB to 2 GiB | Not available     |
| Growth     | 256 MiB to 2 GiB | 256 MiB to 8 GiB  |
| Business   | 256 MiB to 2 GiB | 256 MiB to 8 GiB  |
| Enterprise | 256 MiB to 2 GiB | 256 MiB to 16 GiB |

If a job exceeds its worker's memory allocation, the worker restarts and Laravel Cloud redelivers the job. In Laravel PHP, the failure usually appears as a fatal error reporting that the allowed memory size was exhausted. When workers restart repeatedly, check the **Memory** chart on the Queues dashboard.

See the [queue worker memory sizing guide](https://cloud.laravel.com/docs/knowledge-base/sizing-queue-worker-memory.md) for guidance on selecting a size.

> [!NOTE]
>
> Managed queue sizes are independent of App and worker cluster sizes. For queues created before Flex and Pro, see [Upgrading from earlier managed queues](#upgrading-from-earlier-managed-queues).

### Worker autoscaling

Each queue scales between a configured minimum and maximum number of workers. The lowest allowed minimum depends on the queue's [compute class](#compute-classes). Choose a maximum that your database, APIs, and other downstream systems can handle in parallel.

![Configuring a managed queue's worker autoscaling](https://mintcdn.com/cloud/jKtNndEJSNESlieA/images/managed-queue-autoscaling.png?fit=max&auto=format&n=jKtNndEJSNESlieA&q=85&s=d90114887622b7763d9d902b2e8a1b6d)

| Plan       | Maximum workers per queue |
| ---------- | ------------------------- |
| Starter    | 3                         |
| Growth     | 100                       |
| Business   | 500                       |
| Enterprise | 1,000                     |

Business and Enterprise organizations that need more workers per queue may [contact support](https://cloud.laravel.com/docs/support.md) to raise this limit.

If you are on the Growth plan and need more workers per queue or larger [worker memory sizes](#memory-allocation), [contact support](https://cloud.laravel.com/docs/support.md) to [request higher limits](https://cloud.laravel.com/docs/pricing.md#raising-plan-limits).

Laravel Cloud measures queue depth and job duration to add and remove workers. As the queue drains, Laravel Cloud removes workers gradually.

**Scheduled autoscaling.** Managed queues also support scheduled autoscaling, which temporarily changes the minimum and maximum worker count on a one-time or recurring schedule. Scheduled overrides follow the same rules as [scheduled autoscaling](https://cloud.laravel.com/docs/compute.md#scheduled-autoscaling) for compute clusters.

**Advanced settings.** Organizations with the advanced managed queues entitlement can override visibility and graceful shutdown timeouts from a queue's **Advanced** tab. Flex queues cannot extend the graceful shutdown timeout beyond 90 seconds. Most applications should use Laravel Cloud's defaults.

**Worker options.** A queue's settings also include its worker's options. Laravel PHP queues offer `--tries`, `--backoff`, `--timeout`, and `--force`, and Rails queues offer `--tries` and `--backoff`. Laravel Rust, Laravel Go, and Symfony applications configure retries and timeouts themselves, so their queues have no worker options.

## Connect your application

> [tab] Laravel Rust
>
> Managed queues require the `sqs` Cargo feature on your `laravel-rust` dependency. New Laravel Rust applications enable it by default:
>
> ```toml theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> [dependencies]
> laravel-rust = { version = "0.1", features = ["database-postgres", "redis", "sqs"] }
> ```
>
> When you attach a managed queue, Laravel Cloud sets `QUEUE_CONNECTION=cloud` and the queue's configuration, so jobs your application dispatches go to the managed queue without further configuration. Failed jobs appear in the Queues dashboard, where you may retry them. See the [Laravel Rust deploy guide](https://cloud.laravel.com/docs/deploy-guides/laravel-rust.md#queues) to learn more.

> [tab] Laravel Go
>
> When you attach a managed queue, Laravel Cloud sets `QUEUE_CONNECTION=cloud` and the queue's configuration, so jobs your application dispatches go to the managed queue without further configuration. Failed jobs appear in the Queues dashboard, where you may retry them. See the [Laravel Go deploy guide](https://cloud.laravel.com/docs/deploy-guides/laravel-go.md#queues) to learn more.

> [tab] Laravel PHP
>
> ### Requirements
>
> Managed queues require Laravel 11.55.0, 12.63.0, 13.19.0, or newer and the `aws/aws-sdk-php` package in your `composer.json`:
>
> ```sh theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> composer update laravel/framework
> composer require aws/aws-sdk-php
> ```
>
> ### Queue connection
>
> When you deploy a managed queue, Laravel Cloud sets `QUEUE_CONNECTION=cloud` for the environment. Jobs dispatched without an explicit connection use the managed queue.
>
> > [!WARNING]
> >
> > Any job dispatched without an explicit connection, including jobs previously processed with the `database`, `redis`, or another driver, routes to a managed queue once one exists in the environment.
>
> To continue using another driver for some jobs, set `QUEUE_CONNECTION` to that driver and dispatch managed-queue jobs explicitly with `->onConnection('cloud')`. Laravel applications that use the default `database` driver are the most likely to be affected.
>
> ### Setting a default queue
>
> The default managed queue receives jobs dispatched without an explicit queue name. For example, `dispatch(new SendEmail)` uses the default queue rather than a queue literally named `default`. You may rename the default queue without changing these dispatch calls.

> [tab] Symfony
>
> ### Requirements
>
> Symfony applications use the [`laravel/laravel-cloud-symfony`](https://github.com/laravel/laravel-cloud-symfony) package, which provides a `cloud` Messenger transport:
>
> ```sh theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> composer require laravel/laravel-cloud-symfony
> ```
>
> Register its bundle in `config/bundles.php`:
>
> ```php theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> return [
>     // ...
>     Laravel\Cloud\Symfony\LaravelCloudBundle::class => ['all' => true],
> ];
> ```
>
> > [!NOTE]
> >
> > The package does not ship a Symfony Flex recipe, so register the bundle manually.
>
> ### Routing messages
>
> The package provides a `cloud` Messenger transport with no DSN configuration required. Route messages to it in `config/packages/messenger.yaml`:
>
> ```yaml theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> framework:
>   messenger:
>     routing:
>       '*': cloud
> ```
>
> If your application uses the conventional `async` transport, Laravel Cloud injects `MESSENGER_TRANSPORT_DSN=laravel-cloud://managed-queue` so it works without changes.
>
> ### Multiple queues, FIFO, and retries
>
> Use `CloudQueueStamp` to dispatch a Symfony message to a named queue. Without a stamp, messages use the environment's default queue:
>
> ```php theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> use Laravel\Cloud\Symfony\Queue\Messenger\CloudQueueStamp;
> use Symfony\Component\Messenger\MessageBusInterface;
>
> $bus->dispatch(new ProcessReport($report), [new CloudQueueStamp('critical')]);
> ```
>
> Use `CloudFifoStamp` with a `.fifo` queue when you need to set its ordering or deduplication key:
>
> ```php theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> use Laravel\Cloud\Symfony\Queue\Messenger\CloudFifoStamp;
> use Laravel\Cloud\Symfony\Queue\Messenger\CloudQueueStamp;
>
> $bus->dispatch(new ProcessOrder($order), [
>     new CloudQueueStamp('orders.fifo'),
>     new CloudFifoStamp(
>         messageGroupId: 'customer-'.$order->customerId,
>         messageDeduplicationId: 'order-'.$order->id,
>     ),
> ]);
> ```
>
> On a standard queue, `CloudMessageGroupStamp` enables [SQS fair queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-fair-queues.html), so one noisy tenant does not starve the others. Unlike FIFO, the group ID does not impose ordering or deduplication.
>
> ### Delays and retries
>
> A `DelayStamp` on a standard queue maps to an SQS per-message delivery delay, capped at 15 minutes. Requesting a longer delay throws. FIFO queues do not support per-message delays.
>
> Symfony Messenger controls retries for the `cloud` transport:
>
> ```yaml theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> framework:
>   messenger:
>     transports:
>       cloud:
>         retry_strategy:
>           max_retries: 3
>           delay: 1000
>           multiplier: 2
>           max_delay: 0
> ```
>
> If a message exhausts its retries or throws `UnrecoverableExceptionInterface`, Laravel Cloud records it as a failed job in the dashboard.
>
> ### Local development
>
> Override the `cloud` transport in your `dev` environment to process messages inline without SQS:
>
> ```yaml theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> when@dev:
>   framework:
>     messenger:
>       transports:
>         cloud: 'sync://'
> ```
>
> See the [`laravel/laravel-cloud-symfony` documentation](https://github.com/laravel/laravel-cloud-symfony) for all stamps and configuration options.

> [tab] Rails
>
> ### Requirements
>
> Rails applications use the [`laravel-cloud-rails`](https://github.com/laravel/laravel-cloud-rails) gem, which provides a `:cloud` Active Job adapter for Rails 7.1 or newer:
>
> ```sh theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> bundle add laravel-cloud-rails
> ```
>
> ### Queue adapter
>
> Set the `:cloud` adapter in `config/environments/production.rb`:
>
> ```ruby theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> config.active_job.queue_adapter = :cloud
> ```
>
> Laravel Cloud provides the queue configuration and runs the `bundle exec laravel-cloud queue:work` workers.
>
> ### Dispatching jobs
>
> Laravel Cloud sends each job to the managed queue that matches its queue name. Jobs on Active Job's default queue go to the environment's default managed queue:
>
> ```ruby theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> class ProcessReportJob < ApplicationJob
>   queue_as :critical
> end
>
> ProcessReportJob.perform_later(report)
> ProcessReportJob.set(wait: 5.minutes).perform_later(report)
> ```
>
> On a standard queue, a `wait` or `wait_until` delay can be at most 15 minutes. Longer delays raise `LaravelCloud::Queue::InvalidDispatch`. FIFO queues don't support delays. The adapter ignores Active Job's `priority`.
>
> ### FIFO and fair queues
>
> To set a message group ID or a deduplication ID, include `LaravelCloud::Queue::MessageAttributes`. On a `.fifo` queue, the message group ID controls ordering and the deduplication ID prevents duplicate jobs:
>
> ```ruby theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> class ProcessOrderJob < ApplicationJob
>   include LaravelCloud::Queue::MessageAttributes
>
>   queue_as "orders.fifo"
>
>   message_group_id { "customer-#{arguments.first.customer_id}" }
>   message_deduplication_id { "order-#{arguments.first.id}" }
> end
> ```
>
> On a standard queue, `message_group_id` enables [SQS fair queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-fair-queues.html), so a message group with a large backlog doesn't delay jobs in other groups. Deduplication IDs require a FIFO queue.
>
> ### Retries
>
> `retry_on` and `discard_on` work as they do with other adapters. A retry wait can be at most 12 hours. All of a job's `retry_on` rules share one attempt count. When a job raises an exception that it doesn't handle, Laravel Cloud records the job as failed in the dashboard.
>
> ### Local development
>
> Managed queues exist only on Laravel Cloud, so use another adapter in `config/environments/development.rb`:
>
> ```ruby theme={"theme":{"light":"min-light","dark":"material-theme-palenight"}}
> config.active_job.queue_adapter = :async
> ```
>
> See the [`laravel-cloud-rails` documentation](https://github.com/laravel/laravel-cloud-rails) for all configuration options.

## Operate managed queues

### How jobs are processed

Laravel Cloud long-polls each queue and delivers jobs directly to workers. When workers are running, they usually pick up jobs within milliseconds. When a Flex queue wakes from zero, workers pick up jobs within a second. There is no polling interval to configure.

Laravel Cloud extends a job's visibility timeout in three-minute increments while it runs. If a worker crashes or stops before the job completes, Laravel Cloud retries the job. Design jobs to tolerate at-least-once delivery.

When a worker must stop, Flex workers have 90 seconds and Pro workers have one hour to finish their current job. Run jobs that may exceed 90 seconds on Pro.

### Filesystem

Each managed queue worker has its own ephemeral filesystem. Every 1 GiB of worker memory provides 512 MiB of temporary disk space. Jobs do not share files, and Laravel Cloud resets the filesystem whenever it replaces a worker. Use [Laravel Object Storage](https://cloud.laravel.com/docs/resources/object-storage.md) for persistent files.

### Observability

The **Queues** dashboard, under an environment's **Monitoring** tab, shows job volume, processing duration, memory usage, active workers, and failed jobs for every managed queue. See [Queue metrics](https://cloud.laravel.com/docs/metrics/queues.md) for what each metric means. You can inspect, retry, or delete failed jobs from the dashboard or the Laravel Cloud API. Retries and deletions require edit access to the environment.

![The Queues dashboard showing per-queue metrics and failed jobs](https://mintcdn.com/cloud/jKtNndEJSNESlieA/images/queues-tab.png?fit=max&auto=format&n=jKtNndEJSNESlieA&q=85&s=5b4622f9f1e9b9074def7762072bb9c5)

![Inspecting a failed job](https://mintcdn.com/cloud/jKtNndEJSNESlieA/images/queue-failed-job.png?fit=max&auto=format&n=jKtNndEJSNESlieA&q=85&s=aa2e065ea4adb7bf429de0b95ac25703)

The environment's [Logs](https://cloud.laravel.com/docs/logs.md) tab under **Monitoring** includes worker output.

### Pausing and purging

Pause a queue from its canvas menu to stop processing while allowing in-flight jobs to finish. Laravel Cloud stops polling and scales workers to zero, so no worker or polling charges accrue while it is paused. New jobs remain in the queue until you resume it. In Laravel PHP, the `queue:pause` Artisan command is not supported. Pause and purge actions require edit access to the environment.

Purging removes every waiting job and cannot be undone. A purge may take up to 60 seconds and does not affect jobs that workers are already processing.

### Preview environments

Managed queues work in [preview environments](https://cloud.laravel.com/docs/preview-environments.md). Each preview receives isolated queues and workers, billed like other preview resources.

## Pricing

Managed queues are billed for worker time and queue operations. Flex workers are billed only while running, while Pro workers are billed continuously. For example, a Flex queue that runs three workers for 20 minutes is billed for 3,600 worker-seconds.

Standard queue operations cost **\$1 per 1 million operations** and FIFO operations cost **\$1.10 per 1 million operations**. Dispatching, starting, and deleting a successful job each count as an operation. Long-running jobs record additional visibility-extension operations while they run. Laravel Cloud measures payload-bearing dispatches and starts in 64 KB chunks. A job payload may be up to 1 MiB. Laravel Cloud's polling baseline is approximately \$0.13 per queue each month. See [Managed queues pricing](https://cloud.laravel.com/docs/pricing.md#managed-queues) for current regional pricing and plan limits.

## Migration and compatibility

### Limitations

See [Queue types](#queue-types) for the delivery, ordering, and delay guarantees of standard and FIFO queues.

In Laravel PHP, Laravel Horizon and the `queue:failed`, `queue:retry`, and `queue:clear` Artisan commands do not support managed queues. Use the Queues dashboard or Laravel Cloud API to manage failed jobs.

### Upgrading from earlier managed queues

The latest managed queue generation automatically manages polling, visibility, and shutdown timeouts. To upgrade an earlier queue, update Laravel to a supported version and commit the updated `composer.lock`. Then select a Flex or Pro size in the queue settings and deploy. Your queue keeps its earlier runtime and settings until you select a new size.

After you upgrade a queue, its previous polling interval setting no longer appears. Its visibility and shutdown timeouts return to the defaults unless your organization has the advanced managed queues entitlement. Failed jobs carry over, but the queue cannot return to its earlier runtime.

Queues that have not been upgraded retain their current settings and pricing until Laravel Cloud retires the earlier generation on **September 30, 2026**. Those queues stop processing after that date. Because the underlying SQS queue retains a message for at most 14 days, jobs that remain unprocessed for longer than 14 days are lost.

### Migrating from queue clusters

Queue clusters are deprecated, and Laravel Cloud will sunset them on **September 30, 2026**. To move a queue cluster to managed queues, create a managed queue with the same queue name and choose an appropriate memory size and worker maximum. Deploy, then use the Queues dashboard to verify that jobs process. Let the old queue drain before deleting its queue cluster. If a queue cluster processes several queue names, create a managed queue for each name.

For complete instructions, including migration to worker clusters, see [Migrate from queue clusters](https://cloud.laravel.com/docs/knowledge-base/migrate-from-queue-clusters.md).

## Queue workers and scale to zero

Queued jobs do not wake an environment that has [scaled to zero](https://cloud.laravel.com/docs/compute.md#scale-to-zero). A self-managed queue worker runs only while the environment is awake. Examples include a worker such as `php artisan queue:work` or `celery worker` running as a background process on your App cluster, or on a Worker cluster that sleeps alongside it. The worker processes jobs until the sleep timeout elapses, and any job still running at that point is interrupted. To run a self-managed worker periodically while your environment otherwise sleeps, configure a [manual wake interval](https://cloud.laravel.com/docs/compute.md#manual-wake-interval).

Use managed queues for queued jobs on environments that scale to zero. Managed queues run on their own compute and wake on their own when jobs arrive, so jobs keep processing while your environment sleeps. Alternatively, run your queue workers on a [Worker cluster](https://cloud.laravel.com/docs/workers.md#workers-and-scale-to-zero) that stays awake.
