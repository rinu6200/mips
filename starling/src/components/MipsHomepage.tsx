/* eslint-disable react/no-unescaped-entities */
"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Menu, X, ArrowRight, Calendar, Users, Zap, Settings, Brain, Activity, TrendingUp, Cpu, Network, CheckCircle, Star, Quote, LucideIcon } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

type MarketKey = 'automotive' | 'industrial' | 'edge';

const colorMaps: Record<string, any> = {
  blue: {
    gradientCard: "from-blue-50 dark:from-blue-900/20",
    border: "border-blue-100 dark:border-blue-900/50",
    hoverBorder: "hover:border-blue-300 dark:hover:border-blue-700",
    iconGradient: "from-blue-500 to-blue-700",
    text: "text-blue-600",
    bg: "bg-blue-600",
    buttonGradient: "from-blue-600 to-blue-700",
    progressGradient: "from-blue-400 to-blue-600"
  },
  purple: {
    gradientCard: "from-purple-50 dark:from-purple-900/20",
    border: "border-purple-100 dark:border-purple-900/50",
    hoverBorder: "hover:border-purple-300 dark:hover:border-purple-700",
    iconGradient: "from-purple-500 to-purple-700",
    text: "text-purple-600",
    bg: "bg-purple-600",
    buttonGradient: "from-purple-600 to-purple-700",
    progressGradient: "from-purple-400 to-purple-600"
  },
  green: {
    gradientCard: "from-green-50 dark:from-green-900/20",
    border: "border-green-100 dark:border-green-900/50",
    hoverBorder: "hover:border-green-300 dark:hover:border-green-700",
    iconGradient: "from-green-500 to-green-700",
    text: "text-green-600",
    bg: "bg-green-600",
    buttonGradient: "from-green-600 to-green-700",
    progressGradient: "from-green-400 to-green-600"
  }
};

const MipsHomepage = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [currentTestimonial, setCurrentTestimonial] = useState(0);
  const [performanceData, setPerformanceData] = useState({ throughput: 0, efficiency: 0, speed: 0 });
  const [selectedMarket, setSelectedMarket] = useState<MarketKey>('automotive');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [formData, setFormData] = useState({ name: '', email: '', company: '', message: '' });
  const [showNotification, setShowNotification] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');

  const testimonials = [
    { quote: "The MIPS Atlas portfolio aligns tightly with the compute requirements for physical AI and robotics. Working with its customers, MIPS provides a unique multi-threaded architecture with optimized instructions to deliver event-driven low-latency performance.", author: "Jim McGregor", title: "Principal Analyst, Tirias Research" },
    { quote: "The MIPS Atlas portfolio represents a significant leap forward in enabling Physical AI at the edge, delivering the real-time compute power needed for autonomous platforms to thrive in industrial and automotive applications.", author: "Steven Dickens", title: "CEO and Principal Analyst, HyperFRAME Research" },
    { quote: "This development is significant both for MIPS in that it is a big move up the value chain, utilizing its experience from the automotive and advanced driver assistance systems (ADAS) data processing world.", author: "Nitin Dahad", title: "Editor-in-Chief at EE Times" }
  ];

  const markets = {
    automotive: {
      title: "Automotive", icon: Activity, color: "blue", stats: [
        { label: "Performance Increase", value: "5×", description: "Faster processing speed" },
        { label: "Throughput Efficiency", value: "40%", description: "Better system performance" },
        { label: "AI Stack Efficiency", value: "30%", description: "Improved utilization" },
        { label: "ADAS Deployment", value: "70%", description: "L2+ front cameras globally" }
      ], features: ["Real-time latency sensitive cores", "High-performance multi-core chiplets", "Functional safety compliance", "Automotive-grade reliability"]
    },
    industrial: {
      title: "Industrial", icon: Settings, color: "green", stats: [
        { label: "Power Efficiency", value: "60%", description: "Reduced power consumption" },
        { label: "Data Movement", value: "3×", description: "Faster processing" },
        { label: "Scalability", value: "100%", description: "Multi-core architecture" },
        { label: "Integration", value: "Seamless", description: "Heterogeneous computing" }
      ], features: ["Coherent multi-core architecture", "Heterogeneous computing support", "Power-constrained optimization", "Industrial-grade durability"]
    },
    edge: {
      title: "Edge AI", icon: Brain, color: "purple", stats: [
        { label: "Code Size", value: "50%", description: "More compact" },
        { label: "Performance", value: "4×", description: "Enhanced system speed" },
        { label: "Customization", value: "Full", description: "Application-specific" },
        { label: "Integration", value: "Easy", description: "Plug-and-play design" }
      ], features: ["Compact code optimization", "Edge-specific design", "Custom processor integration", "Embedded application focus"]
    }
  };

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTestimonial((prev) => (prev + 1) % testimonials.length);
    }, 6000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const animateMetrics = () => {
      setPerformanceData({ throughput: 0, efficiency: 0, speed: 0 });
      setTimeout(() => {
        setPerformanceData({
          throughput: Math.random() * 100,
          efficiency: 85 + Math.random() * 15,
          speed: 75 + Math.random() * 25
        });
      }, 500);
    };
    animateMetrics();
    const interval = setInterval(animateMetrics, 10000);
    return () => clearInterval(interval);
  }, []);

  /* Dead/unused handlers & component commented out for coverage:
  const handleNewsletterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newsletterEmail) {
      setNotificationMessage('Thank you for subscribing!');
      setShowNotification(true);
      setNewsletterEmail('');
      setTimeout(() => setShowNotification(false), 3000);
    }
  };

  const handleFormSubmit = () => {
    if (formData.name && formData.email) {
      setNotificationMessage('Thank you! We\'ll be in touch soon.');
      setShowNotification(true);
      setFormData({ name: '', email: '', company: '', message: '' });
      setTimeout(() => setShowNotification(false), 3000);
    }
  };

  const AnimatedCounter = ({ target, suffix = "", duration = 2000 }: { target: string | number; suffix?: string; duration?: number }) => {
    const [count, setCount] = useState(0);
    const [hasAnimated, setHasAnimated] = useState(false);

    useEffect(() => {
      if (!hasAnimated) {
        setHasAnimated(true);
        const start = 0;
        const end = parseFloat(target.toString());
        const startTime = performance.now();
        const animate = (currentTime: number) => {
          const elapsed = currentTime - startTime;
          const progress = Math.min(elapsed / duration, 1);
          const easeOutCubic = 1 - Math.pow(1 - progress, 3);
          setCount(start + (end - start) * easeOutCubic);
          if (progress < 1) requestAnimationFrame(animate);
        };
        requestAnimationFrame(animate);
      }
    }, [target, duration, hasAnimated]);

    return <span className="font-bold text-2xl">{Math.round(count * 10) / 10}{suffix}</span>;
  };
  */

  return (
    <div className="min-h-screen bg-card text-neutral-900 overflow-x-hidden">
      <style>{`
        @keyframes floating {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-10px); }
        }
        .floating { animation: floating 3s ease-in-out infinite; }
      `}</style>

      {showNotification && (
        <div className="fixed top-4 right-4 bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg z-50 flex items-center space-x-2">
          <CheckCircle size={20} />
          <span>{notificationMessage}</span>
        </div>
      )}

      <nav className="bg-card shadow-sm border-b border-border sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            {/* Logo */}
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-blue-700 rounded-lg flex items-center justify-center">
                <Cpu className="text-white" size={20} />
              </div>
              <div className="text-xl sm:text-2xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
                MIPS (Staging)
              </div>
            </div>

            {/* Desktop Navigation */}
            <div className="hidden lg:flex items-center space-x-6">
              <button className="text-neutral-700 hover:text-blue-600 transition-colors font-medium">Products</button>
              <button className="text-neutral-700 hover:text-blue-600 transition-colors font-medium">Solutions</button>
              <button className="text-neutral-700 hover:text-blue-600 transition-colors font-medium">Resources</button>
              <button className="text-neutral-700 hover:text-blue-600 transition-colors font-medium">Company</button>
              <button className="text-neutral-700 hover:text-blue-600 transition-colors font-medium">News</button>

              {/* Customer Portal Link - Desktop */}
              <ThemeToggle />
              <Link
                href="/login"
                className="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-semibold transition-all hover:scale-105 shadow-sm"
              >
                <Settings size={18} />
                <span>Customer Portal</span>
              </Link>
            </div>

            {/* Mobile: Customer Portal + Hamburger Menu */}
            <div className="flex lg:hidden items-center space-x-2">
              <ThemeToggle />
              {/* Customer Portal - Mobile */}
              <Link
                href="/login"
                className="flex items-center space-x-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg font-semibold transition-all shadow-sm text-sm"
              >
                <Settings size={16} />
                <span>Portal</span>
              </Link>

              {/* Hamburger Menu Button */}
              <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="p-2 text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors"
                aria-label="Toggle menu"
              >
                {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
              </button>
            </div>
          </div>

          {/* Mobile Menu Dropdown */}
          {isMenuOpen && (
            <div className="lg:hidden py-4 border-t border-border">
              <div className="flex flex-col space-y-3">
                <button
                  onClick={() => setIsMenuOpen(false)}
                  className="text-left text-neutral-700 hover:text-blue-600 transition-colors font-medium py-2"
                >
                  Products
                </button>
                <button
                  onClick={() => setIsMenuOpen(false)}
                  className="text-left text-neutral-700 hover:text-blue-600 transition-colors font-medium py-2"
                >
                  Solutions
                </button>
                <button
                  onClick={() => setIsMenuOpen(false)}
                  className="text-left text-neutral-700 hover:text-blue-600 transition-colors font-medium py-2"
                >
                  Resources
                </button>
                <button
                  onClick={() => setIsMenuOpen(false)}
                  className="text-left text-neutral-700 hover:text-blue-600 transition-colors font-medium py-2"
                >
                  Company
                </button>
                <button
                  onClick={() => setIsMenuOpen(false)}
                  className="text-left text-neutral-700 hover:text-blue-600 transition-colors font-medium py-2"
                >
                  News
                </button>
              </div>
            </div>
          )}
        </div>
      </nav>

      <section className="relative bg-gradient-to-br from-blue-50 via-white to-purple-50 dark:from-blue-950/40 dark:via-background dark:to-purple-950/40 overflow-hidden">
        <div className="absolute inset-0 opacity-30">
          <div className="absolute top-20 left-10 w-72 h-72 bg-blue-200 dark:bg-blue-900 rounded-full mix-blend-multiply filter blur-3xl animate-pulse"></div>
          <div className="absolute top-40 right-10 w-96 h-96 bg-purple-200 dark:bg-purple-900 rounded-full mix-blend-multiply filter blur-3xl animate-pulse delay-1000"></div>
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 lg:py-32">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
            <div className="space-y-8">
              <div className="inline-block">
                <div className="bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 px-4 py-2 rounded-full text-sm font-semibold flex items-center space-x-2">
                  <Zap size={16} />
                  <span>Next-Gen Compute for Physical AI</span>
                </div>
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight">
                Powering the{' '}
                <span className="bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
                  Future of Autonomous Intelligence
                </span>
              </h1>

              <p className="text-lg sm:text-xl text-neutral-700 leading-relaxed max-w-xl">
                MIPS Atlas portfolio delivers high-performance, real-time computing solutions purpose-built for Physical AI applications in automotive, industrial, and edge computing.
              </p>

              <div className="flex flex-col sm:flex-row gap-4">
                <a
                  href="https://mips.com/products/software/mips-atlas-explorer/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-4 rounded-xl font-semibold transition-all hover:scale-105 shadow-lg flex items-center justify-center space-x-2 group"
                >
                  <span>Try Atlas Explorer</span>
                  <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </a>
                {/* <button className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-4 rounded-xl font-semibold transition-all hover:scale-105 shadow-lg flex items-center justify-center space-x-2 group">
                  <span>Explore Atlas</span>
                  <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </button> */}
                <button className="bg-card hover:bg-muted text-neutral-900 px-8 py-4 rounded-xl font-semibold transition-all border-2 border-border hover:border-blue-300 shadow-sm flex items-center justify-center space-x-2">
                  <Calendar size={20} />
                  <span>Schedule Demo</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-8 pt-4">
                <div>
                  <div className="text-3xl sm:text-4xl font-bold text-blue-600">5×</div>
                  <div className="text-sm text-neutral-600 mt-1">Performance Boost</div>
                </div>
                <div>
                  <div className="text-3xl sm:text-4xl font-bold text-blue-600">40%</div>
                  <div className="text-sm text-neutral-600 mt-1">Higher Efficiency</div>
                </div>
                <div>
                  <div className="text-3xl sm:text-4xl font-bold text-blue-600">&lt;1ms</div>
                  <div className="text-sm text-neutral-600 mt-1">Real-Time Latency</div>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="bg-card rounded-2xl shadow-2xl p-6 sm:p-8 border border-border floating">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-xl font-bold text-neutral-900">System Performance</h3>
                  <div className="flex space-x-2">
                    <div className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></div>
                    <span className="text-sm text-neutral-600">Live</span>
                  </div>
                </div>

                <div className="space-y-6">
                  {[
                    { label: 'Throughput', value: performanceData.throughput, color: 'blue', unit: '%' },
                    { label: 'Efficiency', value: performanceData.efficiency, color: 'green', unit: '%' },
                    { label: 'Processing Speed', value: performanceData.speed, color: 'purple', unit: '%' }
                  ].map((metric) => (
                    <div key={metric.label}>
                      <div className="flex justify-between mb-2">
                        <span className="text-sm font-medium text-neutral-700">{metric.label}</span>
                        <span className="text-sm font-bold text-neutral-900">{Math.round(metric.value)}{metric.unit}</span>
                      </div>
                      <div className="w-full bg-neutral-200 rounded-full h-3 overflow-hidden">
                        <div
                          className={`h-full bg-gradient-to-r ${colorMaps[metric.color].progressGradient} transition-all duration-1000 ease-out rounded-full`}
                          style={{ width: `${metric.value}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-8 p-4 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 rounded-xl">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
                      <Cpu className="text-white" size={20} />
                    </div>
                    <div>
                      <div className="text-sm font-medium text-neutral-900">Atlas Portfolio</div>
                      <div className="text-xs text-neutral-600">Real-time AI Processing</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="absolute -bottom-4 -right-4 w-32 h-32 bg-gradient-to-br from-blue-400 to-purple-600 rounded-2xl opacity-20 dark:opacity-40 blur-2xl"></div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12 sm:mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-neutral-900 mb-4">
              The Atlas Portfolio
            </h2>
            <p className="text-lg sm:text-xl text-neutral-600 max-w-3xl mx-auto">
              Purpose-built compute solutions for Physical AI workloads across automotive, industrial, and edge applications
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 mb-12">
            {[
              {
                icon: Activity,
                title: "Sense Engines",
                description: "High-performance sensors and perception processing for real-time environmental understanding",
                color: "blue",
                features: ["Vision Processing", "Sensor Fusion", "Real-time Analytics"]
              },
              {
                icon: Brain,
                title: "Think AI",
                description: "Advanced AI inference and decision-making capabilities for intelligent autonomous systems",
                color: "purple",
                features: ["Neural Networks", "Edge Inference", "Low Latency"]
              },
              {
                icon: Zap,
                title: "Act Controllers",
                description: "Precise real-time control systems for actuation and response in physical environments",
                color: "green",
                features: ["Real-time Control", "Safety Critical", "Deterministic"]
              }
            ].map((product, index) => {
              const Icon = product.icon;
              return (
                <div key={index} className={`group bg-gradient-to-br ${colorMaps[product.color].gradientCard} to-white dark:to-card rounded-2xl p-6 sm:p-8 border-2 ${colorMaps[product.color].border} ${colorMaps[product.color].hoverBorder} transition-all hover:shadow-xl cursor-pointer`}>
                  <div className={`w-14 h-14 bg-gradient-to-br ${colorMaps[product.color].iconGradient} rounded-xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform`}>
                    <Icon className="text-white" size={28} />
                  </div>
                  <h3 className="text-2xl font-bold text-neutral-900 mb-3">{product.title}</h3>
                  <p className="text-neutral-700 mb-6 leading-relaxed">{product.description}</p>
                  <div className="space-y-2">
                    {product.features.map((feature, idx) => (
                      <div key={idx} className="flex items-center space-x-2 text-sm">
                        <CheckCircle size={16} className={colorMaps[product.color].text} />
                        <span className="text-neutral-700">{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-muted">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12 sm:mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-neutral-900 mb-4">
              Market Solutions
            </h2>
            <p className="text-lg sm:text-xl text-neutral-600 max-w-3xl mx-auto">
              Tailored compute architectures optimized for specific industry requirements
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-4 mb-12">
            {(Object.entries(markets) as [MarketKey, typeof markets[MarketKey]][]).map(([key, market]) => {
              const Icon = market.icon;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedMarket(key)}
                  className={`flex items-center space-x-3 px-6 py-3 rounded-xl font-semibold transition-all ${selectedMarket === key
                    ? `${colorMaps[market.color].bg} text-white shadow-lg scale-105`
                    : 'bg-card text-neutral-700 hover:bg-neutral-100 border border-border'
                    }`}
                >
                  <Icon size={20} />
                  <span>{market.title}</span>
                </button>
              );
            })}
          </div>

          <div className="bg-card rounded-2xl shadow-xl p-6 sm:p-8 lg:p-12 border border-border">
            <div className="grid lg:grid-cols-2 gap-8 lg:gap-12">
              <div>
                <h3 className="text-2xl sm:text-3xl font-bold text-neutral-900 mb-6">
                  {markets[selectedMarket].title} Solutions
                </h3>
                <div className="grid grid-cols-2 gap-4 sm:gap-6 mb-8">
                  {markets[selectedMarket].stats.map((stat, index) => (
                    <div key={index} className="bg-gradient-to-br from-gray-50 to-card rounded-xl p-4 sm:p-6 border border-border">
                      <div className={`text-3xl sm:text-4xl font-bold ${colorMaps[markets[selectedMarket].color].text} mb-2`}>
                        {stat.value}
                      </div>
                      <div className="text-xs sm:text-sm font-semibold text-neutral-900 mb-1">{stat.label}</div>
                      <div className="text-xs text-neutral-600">{stat.description}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-6">
                <h4 className="text-xl font-bold text-neutral-900">Key Features</h4>
                <div className="space-y-4">
                  {markets[selectedMarket].features.map((feature, index) => (
                    <div key={index} className="flex items-start space-x-3 bg-muted rounded-lg p-4">
                      <CheckCircle size={20} className={`${colorMaps[markets[selectedMarket].color].text} flex-shrink-0 mt-0.5`} />
                      <span className="text-neutral-700 leading-relaxed">{feature}</span>
                    </div>
                  ))}
                </div>
                <button className={`w-full bg-gradient-to-r ${colorMaps[markets[selectedMarket].color].buttonGradient} text-white py-4 px-6 rounded-xl font-semibold hover:shadow-lg transition-all flex items-center justify-center space-x-2 group`}>
                  <span>Explore {markets[selectedMarket].title} Solutions</span>
                  <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-gradient-to-br from-blue-600 to-purple-700 dark:from-blue-950 dark:to-purple-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12 sm:mb-16">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
              Industry Recognition
            </h2>
            <p className="text-lg sm:text-xl text-blue-100 max-w-3xl mx-auto">
              Trusted by leading industry analysts and technology experts
            </p>
          </div>

          <div className="bg-card/10 backdrop-blur-lg rounded-2xl p-6 sm:p-8 lg:p-12 border border-border/20">
            <div className="flex items-center justify-center mb-8">
              <Quote size={48} className="text-white/40" />
            </div>
            <blockquote className="text-center">
              <p className="text-lg sm:text-xl lg:text-2xl text-white mb-8 leading-relaxed italic max-w-4xl mx-auto">
                "{testimonials[currentTestimonial].quote}"
              </p>
              <footer className="text-center">
                <div className="font-bold text-white text-lg">{testimonials[currentTestimonial].author}</div>
                <div className="text-blue-200">{testimonials[currentTestimonial].title}</div>
              </footer>
            </blockquote>

            <div className="flex justify-center space-x-2 mt-8">
              {testimonials.map((_, index) => (
                <button
                  key={index}
                  onClick={() => setCurrentTestimonial(index)}
                  className={`w-2 h-2 rounded-full transition-all ${currentTestimonial === index ? 'bg-card w-8' : 'bg-card/40'
                    }`}
                  aria-label={`Go to testimonial ${index + 1}`}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-16">
            <div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-neutral-900 mb-6">
                Latest News & Insights
              </h2>

              <div className="bg-gradient-to-br from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 rounded-2xl p-6 sm:p-8 mb-6 border border-blue-100 dark:border-blue-900/50">
                <div className="flex items-center space-x-2 text-sm text-blue-600 dark:text-blue-400 font-medium mb-3">
                  <Calendar size={16} />
                  <span>September 4, 2025</span>
                  <span className="bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 px-2 py-1 rounded-full text-xs">Latest</span>
                </div>
                <h3 className="text-xl sm:text-2xl font-bold text-neutral-900 mb-4">
                  MIPS Appoints Michael Zirngibl as Vice President of Business Development to Accelerate EMEA Growth
                </h3>
                <p className="text-neutral-700 mb-6 leading-relaxed">
                  Expansion of EMEA operations signals strong focus on Automotive, Industrial, and Communications Infrastructure market growth, leveraging the industry-leading MIPS Atlas Portfolio.
                </p>
                <button className="inline-flex items-center text-blue-600 font-semibold hover:text-blue-700 transition-colors group">
                  Read Full Article
                  <ArrowRight size={16} className="ml-2 group-hover:translate-x-1 transition-transform" />
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-6">
                <div className="bg-card border border-border rounded-xl p-6 hover:shadow-lg transition-shadow">
                  <div className="flex items-center space-x-2 text-sm text-neutral-500 mb-3">
                    <TrendingUp size={16} />
                    <span>Market Analysis</span>
                  </div>
                  <h4 className="text-lg font-bold text-neutral-900 mb-3">
                    Physical AI Market Reaches $1 Trillion Milestone
                  </h4>
                  <p className="text-neutral-600 text-sm mb-4">
                    Industry report highlights MIPS' strategic position in the rapidly expanding Physical AI ecosystem.
                  </p>
                  <button className="text-blue-600 font-medium text-sm hover:text-blue-700">
                    Learn More →
                  </button>
                </div>

                <div className="bg-card border border-border rounded-xl p-6 hover:shadow-lg transition-shadow">
                  <div className="flex items-center space-x-2 text-sm text-neutral-500 mb-3">
                    <Activity size={16} />
                    <span>Technology</span>
                  </div>
                  <h4 className="text-lg font-bold text-neutral-900 mb-3">
                    New Atlas Explorer Features Released
                  </h4>
                  <p className="text-neutral-600 text-sm mb-4">
                    Enhanced development tools and expanded AI model support now available for Physical AI developers.
                  </p>
                  <button className="text-blue-600 font-medium text-sm hover:text-blue-700">
                    Explore Features →
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-muted rounded-2xl p-6 sm:p-8">
              <h3 className="text-xl sm:text-2xl font-bold text-neutral-900 mb-6 flex items-center">
                <Calendar className="mr-2" size={20} />
                Upcoming Events
              </h3>

              <div className="space-y-4">
                {[
                  { date: 'Oct 15-17', event: 'Automotive AI Summit', location: 'Detroit, MI' },
                  { date: 'Nov 8-10', event: 'Industrial IoT Expo', location: 'Munich, Germany' },
                  { date: 'Dec 3-5', event: 'Edge Computing Conference', location: 'San Jose, CA' }
                ].map((event, index) => (
                  <div key={index} className="bg-card rounded-lg p-4 border border-border hover:border-blue-300 dark:hover:border-blue-700 transition-colors">
                    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start mb-2 gap-2">
                      <div className="text-blue-600 font-semibold text-sm">{event.date}</div>
                      <div className="text-xs text-neutral-500">{event.location}</div>
                    </div>
                    <h4 className="font-medium text-neutral-900">{event.event}</h4>
                  </div>
                ))}
              </div>

              <button className="w-full mt-6 bg-blue-600 text-white py-3 px-4 rounded-lg hover:bg-blue-700 transition-colors font-semibold">
                View All Events
              </button>
            </div>
          </div>
        </div>
      </section>

      <footer className="bg-neutral-900 dark:bg-background text-white dark:text-foreground border-t dark:border-border border-transparent py-12 sm:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-8 mb-12">
            <div className="sm:col-span-2">
              <div className="flex items-center space-x-3 mb-6">
                <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-700 rounded-lg flex items-center justify-center">
                  <Cpu className="text-white" size={24} />
                </div>
                <div className="text-2xl sm:text-3xl font-bold bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent">MIPS</div>
              </div>
              <p className="text-neutral-400 mb-6 leading-relaxed max-w-md">
                Leading innovation in advanced compute solutions for Physical AI. Empowering autonomous platforms with high-performance, real-time computing capabilities.
              </p>
              <div className="flex space-x-4">
                {[
                  { name: 'LinkedIn', url: 'https://linkedin.com/company/mips' },
                  { name: 'Twitter', url: 'https://twitter.com/mipstech' },
                  { name: 'YouTube', url: 'https://youtube.com/mipstech' }
                ].map((social) => (
                  <button key={social.name} className="w-10 h-10 bg-white/10 hover:bg-blue-600 rounded-lg transition-colors flex items-center justify-center" title={social.name}>
                    <Network size={18} />
                  </button>
                ))}
              </div>
            </div>

            {[
              { title: 'Products', links: ['Atlas Portfolio', 'Sense Engines', 'Think AI', 'Act Controllers', 'Explorer Tools'] },
              { title: 'Markets', links: ['Automotive', 'Industrial', 'Edge AI', 'Data Center', 'Communications'] },
              { title: 'Company', links: ['About Us', 'Careers', 'News', 'Events', 'Contact'] }
            ].map((column, index) => (
              <div key={index}>
                <h4 className="text-lg font-semibold mb-6">{column.title}</h4>
                <ul className="space-y-3">
                  {column.links.map((link) => (
                    <li key={link}>
                      <button className="text-neutral-400 hover:text-white transition-colors hover:underline text-left text-sm">
                        {link}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="border-t border-border pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
            <div className="text-neutral-400 text-sm text-center md:text-left">
              © 2025 MIPS Technologies. All rights reserved.
            </div>
            <div className="flex flex-wrap justify-center gap-4 sm:gap-6 text-sm">
              {[
                { name: 'Privacy Policy', url: '/privacy' },
                { name: 'Terms of Service', url: '/terms' },
                { name: 'Cookie Settings', url: '/cookies' }
              ].map((item) => (
                <button key={item.name} className="text-neutral-400 hover:text-white transition-colors">
                  {item.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default MipsHomepage;