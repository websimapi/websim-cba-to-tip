import { Fragment, jsxDEV } from "react/jsx-dev-runtime";
import React, { useState, useEffect, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { WebsimSocket, useQuery } from "@websim/use-query";
const room = new WebsimSocket();
function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [creator, setCreator] = useState(null);
  const [project, setProject] = useState(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [totalTipsReceived, setTotalTipsReceived] = useState(0);
  const [totalRedistributed, setTotalRedistributed] = useState(0);
  const [isPollingForTip, setIsPollingForTip] = useState(false);
  const [lastCheckedTipId, setLastCheckedTipId] = useState(null);
  const [isHalted, setIsHalted] = useState(false);
  const [projectStatus, setProjectStatus] = useState({
    is_halted: false,
    auto_halt_enabled: false,
    auto_halt_threshold_type: "total_tips",
    auto_halt_threshold_value: 1e3,
    auto_halt_triggered: false
  });
  const [showProjectGallery, setShowProjectGallery] = useState(false);
  const [tipComment, setTipComment] = useState("");
  const [tipAmount, setTipAmount] = useState(50);
  useEffect(() => {
    const splash = document.getElementById("splash-screen");
    if (!splash) return;
    if (navigator.webdriver) {
      return;
    }
    const fadeTimer = setTimeout(() => {
      splash.classList.add("fade-out");
    }, 3e3);
    const removeTimer = setTimeout(() => {
      if (splash.parentNode) {
        splash.parentNode.removeChild(splash);
      }
    }, 4e3);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
    };
  }, []);
  const { data: leaderboard, loading: leaderboardLoading } = useQuery(
    room.query(`
            SELECT id, username, total_amount, tip_count, tip_history 
            FROM public.tip_leaderboard 
            ORDER BY total_amount DESC
        `)
  );
  const { data: tippedProjects, loading: projectsLoading } = useQuery(
    room.collection("tipped_projects")
  );
  const { data: projectStatusData } = useQuery(
    room.collection("project_status").filter({ id: "main_status" })
  );
  useEffect(() => {
    if (projectStatusData && projectStatusData.length > 0) {
      const status = projectStatusData[0];
      setIsHalted(status.is_halted);
      setProjectStatus({
        is_halted: status.is_halted || false,
        auto_halt_enabled: status.auto_halt_enabled || false,
        auto_halt_threshold_type: status.auto_halt_threshold_type || "total_tips",
        auto_halt_threshold_value: status.auto_halt_threshold_value || 1e3,
        auto_halt_triggered: status.auto_halt_triggered || false
      });
    } else {
      setIsHalted(false);
      setProjectStatus({
        is_halted: false,
        auto_halt_enabled: false,
        auto_halt_threshold_type: "total_tips",
        auto_halt_threshold_value: 1e3,
        auto_halt_triggered: false
      });
    }
  }, [projectStatusData]);
  useEffect(() => {
    async function initData() {
      const [user, proj, creat] = await Promise.all([
        window.websim.getCurrentUser(),
        window.websim.getCurrentProject(),
        window.websim.getCreator()
      ]);
      setCurrentUser(user);
      setProject(proj);
      setCreator(creat);
    }
    initData();
  }, []);
  useEffect(() => {
    if (leaderboard) {
      const total = leaderboard.reduce((sum, entry) => sum + (entry.total_amount || 0), 0);
      setTotalTipsReceived(total);
    }
  }, [leaderboard]);
  useEffect(() => {
    if (tippedProjects) {
      const total = tippedProjects.filter((p) => p.verification_status === "verified").reduce((sum, project2) => sum + (project2.verified_amount || 0), 0);
      setTotalRedistributed(total);
    }
  }, [tippedProjects]);
  const redistributionPool = Math.floor(totalTipsReceived / 2);
  const redistributionOffset = redistributionPool - totalRedistributed;
  const shouldBeAutoHalted = useMemo(() => {
    if (!projectStatus.auto_halt_enabled) return false;
    if (projectStatus.auto_halt_threshold_type === "total_tips") {
      return totalTipsReceived >= projectStatus.auto_halt_threshold_value;
    } else if (projectStatus.auto_halt_threshold_type === "redistribution_offset") {
      return Math.abs(redistributionOffset) >= projectStatus.auto_halt_threshold_value;
    }
    return false;
  }, [projectStatus, totalTipsReceived, redistributionOffset]);
  const effectivelyHalted = isHalted || shouldBeAutoHalted;
  useEffect(() => {
    if (!projectStatus.auto_halt_enabled || projectStatus.is_halted) return;
    const checkAutoHalt = async () => {
      let shouldHalt = false;
      if (projectStatus.auto_halt_threshold_type === "total_tips") {
        if (totalTipsReceived >= projectStatus.auto_halt_threshold_value) {
          shouldHalt = true;
        }
      } else if (projectStatus.auto_halt_threshold_type === "redistribution_offset") {
        if (Math.abs(redistributionOffset) >= projectStatus.auto_halt_threshold_value) {
          shouldHalt = true;
        }
      }
      if (shouldHalt) {
        console.log("Auto-halt threshold reached, halting system...");
        await room.collection("project_status").upsert({
          id: "main_status",
          ...projectStatus,
          is_halted: true,
          auto_halt_triggered: true
        });
      }
    };
    checkAutoHalt();
  }, [totalTipsReceived, redistributionOffset, projectStatus]);
  const pollForTipComments = async () => {
    if (!currentUser || !project) return;
    try {
      const response = await fetch(`/api/v1/projects/${project.id}/comments?only_tips=true&first=10`);
      const data = await response.json();
      if (data.comments && data.comments.data) {
        for (const commentData of data.comments.data) {
          const comment = commentData.comment;
          if (comment.author.id === currentUser.id && comment.card_data?.type === "tip_comment" && comment.card_data?.credits_spent && comment.id !== lastCheckedTipId) {
            console.log("Detected new tip from current user:", comment);
            setLastCheckedTipId(comment.id);
            await updateLeaderboard(comment);
            setIsPollingForTip(false);
            return true;
          }
        }
      }
    } catch (error) {
      console.error("Error polling for tip comments:", error);
    }
    return false;
  };
  useEffect(() => {
    let pollInterval;
    if (isPollingForTip) {
      console.log("Starting tip polling every 7 seconds...");
      pollInterval = setInterval(async () => {
        const foundTip = await pollForTipComments();
        if (foundTip) {
          clearInterval(pollInterval);
        }
      }, 7e3);
      pollForTipComments().then((foundTip) => {
        if (foundTip) {
          clearInterval(pollInterval);
        }
      });
    }
    return () => {
      if (pollInterval) {
        clearInterval(pollInterval);
      }
    };
  }, [isPollingForTip, currentUser, project, lastCheckedTipId]);
  useEffect(() => {
    const handleCommentCreated = async (data) => {
      if (effectivelyHalted) {
        console.log("Project is halted or should be halted. Ignoring new tip comment.");
        return;
      }
      const comment = data.comment;
      if (comment.card_data?.type === "tip_comment" && comment.card_data?.credits_spent) {
        await updateLeaderboard(comment);
      }
    };
    window.websim.addEventListener("comment:created", handleCommentCreated);
    return () => {
    };
  }, [effectivelyHalted]);
  const updateLeaderboard = async (tipComment2) => {
    const userId = tipComment2.author.id;
    const username = tipComment2.author.username;
    const tipAmount2 = tipComment2.card_data.credits_spent;
    const existing = await room.collection("tip_leaderboard").filter({ id: userId }).getList();
    let currentEntry = existing[0];
    let newTotalAmount = tipAmount2;
    let newTipCount = 1;
    let newTipHistory = [tipComment2];
    if (currentEntry) {
      newTotalAmount = (currentEntry.total_amount || 0) + tipAmount2;
      newTipCount = (currentEntry.tip_count || 0) + 1;
      newTipHistory = [...currentEntry.tip_history || [], tipComment2];
    }
    await room.collection("tip_leaderboard").upsert({
      id: userId,
      username,
      total_amount: newTotalAmount,
      tip_count: newTipCount,
      tip_history: newTipHistory
    });
  };
  const handleTipClick = async () => {
    if (effectivelyHalted) return;
    setShowTipModal(true);
  };
  const handleSubmitTip = async () => {
    if (effectivelyHalted) return;
    try {
      setIsPollingForTip(true);
      setShowTipModal(false);
      const finalComment = tipComment.trim() || "Thanks for creating this tip redistribution system! \u{1F4B0}";
      await window.websim.postComment({
        content: finalComment,
        credits: tipAmount
      });
    } catch (error) {
      console.error("Failed to post tip:", error);
      setIsPollingForTip(false);
    }
  };
  const isCreator = currentUser && creator && currentUser.id === creator.id;
  return /* @__PURE__ */ jsxDEV("div", { className: "min-h-screen p-4", children: [
    /* @__PURE__ */ jsxDEV("div", { className: "max-w-6xl mx-auto", children: [
      /* @__PURE__ */ jsxDEV("div", { className: "fixed top-4 right-4 z-50", children: /* @__PURE__ */ jsxDEV(
        "button",
        {
          onClick: () => setShowProjectGallery(true),
          className: "glass-effect text-white p-3 rounded-full hover:bg-white/20 transition-all duration-300 transform hover:scale-105",
          title: "View Project Gallery",
          children: /* @__PURE__ */ jsxDEV("svg", { width: "24", height: "24", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: [
            /* @__PURE__ */ jsxDEV("rect", { x: "3", y: "3", width: "7", height: "7", rx: "1", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 324,
              columnNumber: 29
            }, this),
            /* @__PURE__ */ jsxDEV("rect", { x: "14", y: "3", width: "7", height: "7", rx: "1", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 325,
              columnNumber: 29
            }, this),
            /* @__PURE__ */ jsxDEV("rect", { x: "3", y: "14", width: "7", height: "7", rx: "1", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 326,
              columnNumber: 29
            }, this),
            /* @__PURE__ */ jsxDEV("rect", { x: "14", y: "14", width: "7", height: "7", rx: "1", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 327,
              columnNumber: 29
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 323,
            columnNumber: 25
          }, this)
        },
        void 0,
        false,
        {
          fileName: "<stdin>",
          lineNumber: 318,
          columnNumber: 21
        },
        this
      ) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 317,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("header", { className: "text-center mb-12", children: [
        effectivelyHalted && /* @__PURE__ */ jsxDEV("div", { className: "bg-red-800 border border-red-600 text-white text-center p-4 rounded-lg mb-8 max-w-4xl mx-auto", children: [
          /* @__PURE__ */ jsxDEV("h3", { className: "font-bold text-lg mb-1", children: "\u26A0\uFE0F Project Halted" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 335,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("p", { className: "text-red-100", children: [
            "Tipping is currently disabled. Any new tips will not be processed or recorded.",
            projectStatus.auto_halt_triggered && /* @__PURE__ */ jsxDEV("span", { className: "block mt-1 text-sm", children: "(Automatically halted due to threshold being reached)" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 339,
              columnNumber: 37
            }, this),
            shouldBeAutoHalted && !isHalted && /* @__PURE__ */ jsxDEV("span", { className: "block mt-1 text-sm", children: "(Auto-halt threshold reached - system will be halted automatically)" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 344,
              columnNumber: 37
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 336,
            columnNumber: 29
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 334,
          columnNumber: 25
        }, this),
        projectStatus.auto_halt_enabled && !effectivelyHalted && /* @__PURE__ */ jsxDEV("div", { className: "bg-yellow-800/30 border border-yellow-600 text-yellow-100 text-center p-3 rounded-lg mb-6 max-w-4xl mx-auto", children: [
          /* @__PURE__ */ jsxDEV("h4", { className: "font-semibold text-sm mb-1", children: "\u{1F504} Auto-Halt Active" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 355,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("p", { className: "text-xs", children: projectStatus.auto_halt_threshold_type === "total_tips" ? /* @__PURE__ */ jsxDEV(Fragment, { children: [
            "System will auto-halt at ",
            projectStatus.auto_halt_threshold_value,
            " total tips (Current: ",
            totalTipsReceived,
            ")"
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 358,
            columnNumber: 37
          }, this) : /* @__PURE__ */ jsxDEV(Fragment, { children: [
            "System will auto-halt at ",
            projectStatus.auto_halt_threshold_value,
            " redistribution offset (Current: ",
            Math.abs(redistributionOffset),
            ")"
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 360,
            columnNumber: 37
          }, this) }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 356,
            columnNumber: 29
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 354,
          columnNumber: 25
        }, this),
        /* @__PURE__ */ jsxDEV("h1", { className: "text-6xl font-bold text-white mb-4", children: "CBA to Tip? \u{1F4B8}" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 366,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV("p", { className: "text-xl text-white/80 mb-6 max-w-3xl mx-auto", children: "Can't Be Arsed to find users to tip? Tip me and I'll redistribute half the total to other projects. It's like tipping with extra steps, but automated! \u{1F916}" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 369,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 inline-block animate-pulse-glow", children: /* @__PURE__ */ jsxDEV("div", { className: "grid grid-cols-1 md:grid-cols-4 gap-8 text-center md:divide-x divide-white/20", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "px-4", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "text-xl md:text-2xl text-white/80 mb-2", children: "Total Tips Received" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 377,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-4xl md:text-5xl font-bold text-yellow-300", children: totalTipsReceived }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 378,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: "credits" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 379,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 376,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "px-4 pt-4 md:pt-0 border-t md:border-t-0 border-white/20", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "text-xl md:text-2xl text-white/80 mb-2", children: "Redistribution Pool" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 382,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-4xl md:text-5xl font-bold text-blue-300", children: redistributionPool }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 383,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: "credits" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 384,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 381,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "px-4 pt-4 md:pt-0 border-t md:border-t-0 border-white/20", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "text-xl md:text-2xl text-white/80 mb-2", children: "Total Redistributed" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 387,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-4xl md:text-5xl font-bold text-green-300", children: totalRedistributed }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 388,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: "credits" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 389,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 386,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "px-4 pt-4 md:pt-0 border-t md:border-t-0 border-white/20", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "text-xl md:text-2xl text-white/80 mb-2", children: "Redistribution Offset" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 392,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: `text-4xl md:text-5xl font-bold ${redistributionOffset > 0 ? "text-red-400" : redistributionOffset < 0 ? "text-green-300" : "text-teal-300"}`, children: redistributionOffset > 0 ? `-${redistributionOffset}` : redistributionOffset < 0 ? `+${Math.abs(redistributionOffset)}` : "0" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 393,
              columnNumber: 33
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: redistributionOffset > 0 ? "Under" : redistributionOffset < 0 ? "Over" : "Balanced" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 402,
              columnNumber: 33
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 391,
            columnNumber: 29
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 375,
          columnNumber: 25
        }, this) }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 374,
          columnNumber: 21
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 332,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "grid md:grid-cols-2 gap-8 mb-12", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 tip-card", children: [
          /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F4B0} Tip Me!" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 412,
            columnNumber: 25
          }, this),
          /* @__PURE__ */ jsxDEV("p", { className: "text-white/80 mb-6", children: "Any tips you send will be automatically redistributed. Half of all received tips gets sent to other projects in the community." }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 413,
            columnNumber: 25
          }, this),
          /* @__PURE__ */ jsxDEV(
            "button",
            {
              onClick: handleTipClick,
              disabled: isPollingForTip || effectivelyHalted,
              className: `w-full font-bold py-4 px-8 rounded-xl transition-all duration-300 transform hover:scale-105 ${isPollingForTip || effectivelyHalted ? "bg-gray-600 text-white/80 cursor-not-allowed" : "bg-gradient-to-r from-yellow-400 to-orange-500 text-white hover:from-yellow-500 hover:to-orange-600"}`,
              children: effectivelyHalted ? "Tipping Disabled" : isPollingForTip ? "Processing Tip... \u23F3" : "Tip Now! \u26A1"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 417,
              columnNumber: 25
            },
            this
          ),
          isPollingForTip && !effectivelyHalted && /* @__PURE__ */ jsxDEV("p", { className: "text-white/60 text-sm mt-2 text-center", children: "Checking for your tip every 7 seconds..." }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 429,
            columnNumber: 29
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 411,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 tip-card", children: [
          /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3C6} How It Works" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 436,
            columnNumber: 25
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "space-y-4 text-white/80", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "1" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 439,
                columnNumber: 33
              }, this),
              /* @__PURE__ */ jsxDEV("div", { children: "You tip any amount to this project" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 440,
                columnNumber: 33
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 438,
              columnNumber: 29
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-green-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "2" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 443,
                columnNumber: 33
              }, this),
              /* @__PURE__ */ jsxDEV("div", { children: "Your tip gets added to the leaderboard" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 444,
                columnNumber: 33
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 442,
              columnNumber: 29
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "w-8 h-8 bg-purple-500 rounded-full flex items-center justify-center text-sm font-bold mr-4", children: "3" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 447,
                columnNumber: 33
              }, this),
              /* @__PURE__ */ jsxDEV("div", { children: "Half of total tips get redistributed to other projects" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 448,
                columnNumber: 33
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 446,
              columnNumber: 29
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 437,
            columnNumber: 25
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 435,
          columnNumber: 21
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 410,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 mb-8", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3C6} Tip Leaderboard" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 456,
          columnNumber: 21
        }, this),
        leaderboardLoading ? /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: "Loading leaderboard..." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 458,
          columnNumber: 25
        }, this) : leaderboard && leaderboard.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: leaderboard.map((entry, index) => /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-xl p-4", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "flex items-center justify-between mb-2", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-yellow-400 mr-4", children: [
                "#",
                index + 1
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 465,
                columnNumber: 45
              }, this),
              /* @__PURE__ */ jsxDEV(
                "img",
                {
                  src: `https://images.websim.com/avatar/${entry.username}`,
                  alt: entry.username,
                  className: "w-10 h-10 rounded-full mr-4"
                },
                void 0,
                false,
                {
                  fileName: "<stdin>",
                  lineNumber: 468,
                  columnNumber: 45
                },
                this
              ),
              /* @__PURE__ */ jsxDEV("div", { children: [
                /* @__PURE__ */ jsxDEV("div", { className: "text-white font-semibold", children: [
                  "@",
                  entry.username
                ] }, void 0, true, {
                  fileName: "<stdin>",
                  lineNumber: 474,
                  columnNumber: 49
                }, this),
                /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: [
                  entry.tip_count,
                  " tips"
                ] }, void 0, true, {
                  fileName: "<stdin>",
                  lineNumber: 475,
                  columnNumber: 49
                }, this)
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 473,
                columnNumber: 45
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 464,
              columnNumber: 41
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-right", children: [
              /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-green-400", children: entry.total_amount }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 479,
                columnNumber: 45
              }, this),
              /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: "credits" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 480,
                columnNumber: 45
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 478,
              columnNumber: 41
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 463,
            columnNumber: 37
          }, this),
          entry.tip_history && entry.tip_history.length > 0 && /* @__PURE__ */ jsxDEV("div", { className: "mt-3 p-3 bg-white/5 rounded-lg", children: [
            /* @__PURE__ */ jsxDEV("h4", { className: "text-sm font-semibold text-white/80 mb-2", children: "\u{1F4AD} Project Preferences:" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 487,
              columnNumber: 45
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "space-y-2 max-h-32 overflow-y-auto", children: entry.tip_history.slice(-3).reverse().map((tip, tipIndex) => /* @__PURE__ */ jsxDEV("div", { className: "text-xs text-white/70 border-l-2 border-blue-400/50 pl-2", children: [
              /* @__PURE__ */ jsxDEV("span", { className: "text-blue-300 font-medium", children: [
                tip.card_data?.credits_spent,
                " credits:"
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 491,
                columnNumber: 57
              }, this),
              /* @__PURE__ */ jsxDEV("span", { className: "ml-1", children: tip.raw_content || tip.content?.children?.[0]?.children?.[0]?.text || "No message" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 492,
                columnNumber: 57
              }, this)
            ] }, tipIndex, true, {
              fileName: "<stdin>",
              lineNumber: 490,
              columnNumber: 53
            }, this)) }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 488,
              columnNumber: 45
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 486,
            columnNumber: 41
          }, this)
        ] }, entry.id, true, {
          fileName: "<stdin>",
          lineNumber: 462,
          columnNumber: 33
        }, this)) }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 460,
          columnNumber: 25
        }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/80 text-center py-12", children: "No tips yet! Be the first to tip and claim the top spot! \u{1F680}" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 502,
          columnNumber: 25
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 455,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8 mb-8", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white mb-6", children: "\u{1F3AF} Tipped Projects" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 510,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV("p", { className: "text-white/80 mb-6", children: "Projects that have been verified to receive tips from this redistribution system." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 511,
          columnNumber: 21
        }, this),
        projectsLoading ? /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: "Loading tipped projects..." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 515,
          columnNumber: 25
        }, this) : tippedProjects && tippedProjects.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: tippedProjects.filter((project2) => project2.verification_status === "verified").sort((a, b) => new Date(b.metadata?.latest_tip_timestamp || 0) - new Date(a.metadata?.latest_tip_timestamp || 0)).map((project2) => /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-xl p-6", children: /* @__PURE__ */ jsxDEV("div", { className: "flex items-start gap-4", children: [
          project2.metadata?.project_thumbnail && /* @__PURE__ */ jsxDEV(
            "img",
            {
              src: project2.metadata.project_thumbnail,
              alt: project2.metadata?.project_title || "Project thumbnail",
              className: "w-20 h-20 rounded-lg object-cover flex-shrink-0"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 525,
              columnNumber: 45
            },
            this
          ),
          /* @__PURE__ */ jsxDEV("div", { className: "flex-1 min-w-0", children: [
            /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-start mb-4", children: [
              /* @__PURE__ */ jsxDEV(
                "a",
                {
                  href: project2.project_url,
                  target: "_blank",
                  rel: "noopener noreferrer",
                  className: "text-blue-300 hover:text-blue-200 font-semibold text-lg group",
                  children: [
                    project2.metadata?.project_title || "Untitled Project",
                    " ",
                    /* @__PURE__ */ jsxDEV("span", { className: "inline-block transition-transform group-hover:translate-x-1", children: "\u2192" }, void 0, false, {
                      fileName: "<stdin>",
                      lineNumber: 539,
                      columnNumber: 109
                    }, this)
                  ]
                },
                void 0,
                true,
                {
                  fileName: "<stdin>",
                  lineNumber: 533,
                  columnNumber: 49
                },
                this
              ),
              /* @__PURE__ */ jsxDEV("div", { className: "text-right", children: [
                /* @__PURE__ */ jsxDEV("div", { className: "text-2xl font-bold text-green-400", children: project2.verified_amount || 0 }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 542,
                  columnNumber: 53
                }, this),
                /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-sm", children: "credits tipped" }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 543,
                  columnNumber: 53
                }, this)
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 541,
                columnNumber: 49
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 532,
              columnNumber: 45
            }, this),
            project2.metadata?.assigned_tippers && leaderboard && /* @__PURE__ */ jsxDEV("div", { className: "mt-4", children: [
              /* @__PURE__ */ jsxDEV("h4", { className: "text-sm text-white/80 mb-2", children: "Funded By:" }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 548,
                columnNumber: 53
              }, this),
              /* @__PURE__ */ jsxDEV("div", { className: "flex items-center -space-x-2", children: project2.metadata.assigned_tippers.map((tipperId) => {
                const tipper = leaderboard.find((l) => l.id === tipperId);
                if (!tipper) return null;
                return /* @__PURE__ */ jsxDEV(
                  "img",
                  {
                    src: `https://images.websim.com/avatar/${tipper.username}`,
                    alt: tipper.username,
                    title: `${tipper.username} (${tipper.total_amount} credits total, ${tipper.total_amount / 2} redistributed)`,
                    className: "w-8 h-8 rounded-full border-2 border-gray-800"
                  },
                  tipperId,
                  false,
                  {
                    fileName: "<stdin>",
                    lineNumber: 554,
                    columnNumber: 65
                  },
                  this
                );
              }) }, void 0, false, {
                fileName: "<stdin>",
                lineNumber: 549,
                columnNumber: 53
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 547,
              columnNumber: 49
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center text-sm text-white/60 mt-2", children: [
              /* @__PURE__ */ jsxDEV("div", { children: [
                "Tips Sent: ",
                project2.metadata?.tip_comments?.length || 0
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 567,
                columnNumber: 49
              }, this),
              project2.metadata?.latest_tip_timestamp && /* @__PURE__ */ jsxDEV("div", { children: [
                "Latest Tip: ",
                new Date(project2.metadata.latest_tip_timestamp).toLocaleString()
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 571,
                columnNumber: 53
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 566,
              columnNumber: 45
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 531,
            columnNumber: 41
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 523,
          columnNumber: 37
        }, this) }, project2.id, false, {
          fileName: "<stdin>",
          lineNumber: 522,
          columnNumber: 33
        }, this)) }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 517,
          columnNumber: 25
        }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/80 text-center py-8", children: "No verified tipped projects yet." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 582,
          columnNumber: 25
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 509,
        columnNumber: 17
      }, this),
      isCreator && /* @__PURE__ */ jsxDEV("div", { className: "glass-effect rounded-2xl p-8", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center mb-6", children: [
          /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white", children: "\u2699\uFE0F Admin Panel" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 592,
            columnNumber: 29
          }, this),
          /* @__PURE__ */ jsxDEV(
            "button",
            {
              onClick: () => setShowAdmin(!showAdmin),
              className: "bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors",
              children: [
                showAdmin ? "Hide" : "Show",
                " Admin"
              ]
            },
            void 0,
            true,
            {
              fileName: "<stdin>",
              lineNumber: 593,
              columnNumber: 29
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 591,
          columnNumber: 25
        }, this),
        showAdmin && /* @__PURE__ */ jsxDEV(
          AdminPanel,
          {
            tippedProjects,
            leaderboard,
            isHalted,
            effectivelyHalted,
            shouldBeAutoHalted,
            projectStatus,
            totalTipsReceived,
            redistributionOffset
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 602,
            columnNumber: 29
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 590,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 315,
      columnNumber: 13
    }, this),
    showTipModal && /* @__PURE__ */ jsxDEV("div", { className: "modal-overlay", onClick: () => setShowTipModal(false), children: /* @__PURE__ */ jsxDEV("div", { className: "modal-content glass-effect rounded-2xl p-6 max-w-md", onClick: (e) => e.stopPropagation(), children: [
      /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center mb-6", children: [
        /* @__PURE__ */ jsxDEV("h2", { className: "text-2xl font-bold text-white", children: "\u{1F4B0} Customize Your Tip" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 622,
          columnNumber: 29
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: () => setShowTipModal(false),
            className: "bg-red-600 hover:bg-red-700 text-white p-2 rounded-lg transition-colors",
            children: /* @__PURE__ */ jsxDEV("svg", { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ jsxDEV("path", { d: "M18 6L6 18M6 6l12 12", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 628,
              columnNumber: 37
            }, this) }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 627,
              columnNumber: 33
            }, this)
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 623,
            columnNumber: 29
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 621,
        columnNumber: 25
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: [
        /* @__PURE__ */ jsxDEV("div", { children: [
          /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Tip Amount" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 635,
            columnNumber: 33
          }, this),
          /* @__PURE__ */ jsxDEV(
            "input",
            {
              type: "number",
              value: tipAmount,
              onChange: (e) => setTipAmount(parseInt(e.target.value) || 10),
              min: "10",
              className: "w-full bg-white/10 border border-white/20 rounded-lg px-4 py-3 text-white placeholder-white/50"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 636,
              columnNumber: 33
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 634,
          columnNumber: 29
        }, this),
        /* @__PURE__ */ jsxDEV("div", { children: [
          /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: [
            "What types of projects would you like to support?",
            /* @__PURE__ */ jsxDEV("span", { className: "block text-xs text-white/60 mt-1", children: "This helps the admin redistribute your tip to projects you care about" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 648,
              columnNumber: 37
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 646,
            columnNumber: 33
          }, this),
          /* @__PURE__ */ jsxDEV(
            "textarea",
            {
              value: tipComment,
              onChange: (e) => setTipComment(e.target.value),
              placeholder: "e.g., I'd like to support educational tools, creative games, productivity apps, or any innovative projects...",
              className: "w-full bg-white/10 border border-white/20 rounded-lg px-4 py-3 text-white placeholder-white/50 resize-none",
              rows: 4
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 652,
              columnNumber: 33
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 645,
          columnNumber: 29
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 633,
        columnNumber: 25
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "flex gap-3 mt-6", children: [
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: handleSubmitTip,
            disabled: isPollingForTip,
            className: `flex-1 font-bold py-3 px-6 rounded-xl transition-all duration-300 transform hover:scale-105 ${isPollingForTip ? "bg-gray-600 text-white/80 cursor-not-allowed" : "bg-gradient-to-r from-yellow-400 to-orange-500 text-white hover:from-yellow-500 hover:to-orange-600"}`,
            children: isPollingForTip ? "Processing..." : `Tip ${tipAmount} Credits! \u26A1`
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 663,
            columnNumber: 29
          },
          this
        ),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: () => setShowTipModal(false),
            className: "bg-gray-600 hover:bg-gray-700 text-white px-4 py-3 rounded-xl transition-colors",
            children: "Cancel"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 674,
            columnNumber: 29
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 662,
        columnNumber: 25
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 620,
      columnNumber: 21
    }, this) }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 619,
      columnNumber: 17
    }, this),
    showProjectGallery && /* @__PURE__ */ jsxDEV(
      ProjectGalleryModal,
      {
        onClose: () => setShowProjectGallery(false),
        project
      },
      void 0,
      false,
      {
        fileName: "<stdin>",
        lineNumber: 687,
        columnNumber: 17
      },
      this
    )
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 314,
    columnNumber: 9
  }, this);
}
function ProjectGalleryModal({ onClose, project }) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddProject, setShowAddProject] = useState(false);
  const [projectUrl, setProjectUrl] = useState("");
  const [projectComment, setProjectComment] = useState("");
  const [isPosting, setIsPosting] = useState(false);
  const [userProjects, setUserProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState("");
  useEffect(() => {
    fetchComments();
    fetchUserProjects();
  }, []);
  const fetchUserProjects = async () => {
    try {
      const currentUser = await window.websim.getCurrentUser();
      if (currentUser) {
        const response = await fetch(`/api/v1/users/${currentUser.username}/projects?posted=true&first=50`);
        const data = await response.json();
        if (data.projects && data.projects.data) {
          setUserProjects(data.projects.data.map((item) => item.project));
        }
      }
    } catch (error) {
      console.error("Error fetching user projects:", error);
    }
  };
  const fetchComments = async () => {
    try {
      if (!project) return;
      setLoading(true);
      const response = await fetch(`/api/v1/projects/${project.id}/comments?first=100`);
      const data = await response.json();
      if (data.comments && data.comments.data) {
        const projectComments = data.comments.data.filter((commentData) => {
          const content = commentData.comment.raw_content || "";
          return containsWebsimUrl(content);
        }).map((commentData) => ({
          ...commentData.comment,
          extractedProjects: extractWebsimUrls(commentData.comment.raw_content || "")
        }));
        setComments(projectComments);
      }
    } catch (error) {
      console.error("Error fetching comments:", error);
    } finally {
      setLoading(false);
    }
  };
  const containsWebsimUrl = (text) => {
    const urlPattern = /https:\/\/websim\.com\/(?:p\/[a-z0-9_-]{20}|@[a-zA-Z0-9_]{3,32})\/[a-zA-Z0-9-]{3,50}(?:\/v\d+)?/g;
    return urlPattern.test(text);
  };
  const extractWebsimUrls = (text) => {
    const urlPattern = /https:\/\/websim\.com\/(p\/[a-z0-9_-]{20}|@[a-zA-Z0-9_]{3,32})\/[a-zA-Z0-9-]{3,50}(?:\/v\d+)?/g;
    const matches = text.match(urlPattern) || [];
    return matches.map((url) => ({
      url,
      type: url.includes("/p/") ? "project" : "slug"
    }));
  };
  const handleAddProject = async () => {
    if (!projectComment.trim()) return;
    setIsPosting(true);
    try {
      let finalComment = projectComment;
      if (selectedProject && !containsWebsimUrl(finalComment)) {
        const selectedProj = userProjects.find((p) => p.id === selectedProject);
        if (selectedProj) {
          const projUrl = selectedProj.slug ? `https://websim.com/@${selectedProj.created_by.username}/${selectedProj.slug}` : `https://websim.com/p/${selectedProj.id}`;
          finalComment += `

${projUrl}`;
        }
      }
      if (projectUrl.trim() && containsWebsimUrl(projectUrl)) {
        finalComment += `

${projectUrl.trim()}`;
      }
      await window.websim.postComment({
        content: finalComment
      });
      setProjectComment("");
      setProjectUrl("");
      setSelectedProject("");
      setShowAddProject(false);
      setTimeout(fetchComments, 2e3);
    } catch (error) {
      console.error("Error posting project comment:", error);
    } finally {
      setIsPosting(false);
    }
  };
  return /* @__PURE__ */ jsxDEV("div", { className: "modal-overlay", onClick: onClose, children: /* @__PURE__ */ jsxDEV("div", { className: "modal-content glass-effect rounded-2xl p-6", onClick: (e) => e.stopPropagation(), children: [
    /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center mb-6", children: [
      /* @__PURE__ */ jsxDEV("h2", { className: "text-3xl font-bold text-white", children: "\u{1F3A8} Project Gallery" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 814,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "flex gap-2", children: [
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: () => setShowAddProject(!showAddProject),
            className: "bg-green-600 hover:bg-green-700 text-white p-2 rounded-lg transition-colors",
            title: "Add Project",
            children: /* @__PURE__ */ jsxDEV("svg", { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ jsxDEV("path", { d: "M12 5v14m-7-7h14", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 822,
              columnNumber: 33
            }, this) }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 821,
              columnNumber: 29
            }, this)
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 816,
            columnNumber: 25
          },
          this
        ),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: onClose,
            className: "bg-red-600 hover:bg-red-700 text-white p-2 rounded-lg transition-colors",
            children: /* @__PURE__ */ jsxDEV("svg", { width: "20", height: "20", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ jsxDEV("path", { d: "M18 6L6 18M6 6l12 12", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 830,
              columnNumber: 33
            }, this) }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 829,
              columnNumber: 29
            }, this)
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 825,
            columnNumber: 25
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 815,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 813,
      columnNumber: 17
    }, this),
    showAddProject && /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-lg p-4 mb-6", children: [
      /* @__PURE__ */ jsxDEV("h3", { className: "text-lg font-semibold text-white mb-4", children: "Add Project to Gallery" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 838,
        columnNumber: 25
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: [
        /* @__PURE__ */ jsxDEV("div", { children: [
          /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Comment" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 842,
            columnNumber: 33
          }, this),
          /* @__PURE__ */ jsxDEV(
            "textarea",
            {
              value: projectComment,
              onChange: (e) => setProjectComment(e.target.value),
              placeholder: "Write about your project...",
              className: "w-full bg-white/10 border border-white/20 rounded-lg px-4 py-3 text-white placeholder-white/50",
              rows: 4
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 843,
              columnNumber: 33
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 841,
          columnNumber: 29
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "grid md:grid-cols-2 gap-4", children: [
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Select Your Project" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 854,
              columnNumber: 37
            }, this),
            /* @__PURE__ */ jsxDEV(
              "select",
              {
                value: selectedProject,
                onChange: (e) => setSelectedProject(e.target.value),
                className: "w-full bg-white/10 border border-white/20 rounded-lg px-4 py-2 text-white",
                children: [
                  /* @__PURE__ */ jsxDEV("option", { value: "", children: "-- Choose from your projects --" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 860,
                    columnNumber: 41
                  }, this),
                  userProjects.map((proj) => /* @__PURE__ */ jsxDEV("option", { value: proj.id, children: proj.title || "Untitled Project" }, proj.id, false, {
                    fileName: "<stdin>",
                    lineNumber: 862,
                    columnNumber: 45
                  }, this))
                ]
              },
              void 0,
              true,
              {
                fileName: "<stdin>",
                lineNumber: 855,
                columnNumber: 37
              },
              this
            )
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 853,
            columnNumber: 33
          }, this),
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Or Custom Project URL" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 870,
              columnNumber: 37
            }, this),
            /* @__PURE__ */ jsxDEV(
              "input",
              {
                type: "text",
                value: projectUrl,
                onChange: (e) => setProjectUrl(e.target.value),
                placeholder: "https://websim.com/p/... or @username/slug",
                className: "w-full bg-white/10 border border-white/20 rounded-lg px-4 py-2 text-white placeholder-white/50"
              },
              void 0,
              false,
              {
                fileName: "<stdin>",
                lineNumber: 871,
                columnNumber: 37
              },
              this
            )
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 869,
            columnNumber: 33
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 852,
          columnNumber: 29
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "flex gap-2", children: [
          /* @__PURE__ */ jsxDEV(
            "button",
            {
              onClick: handleAddProject,
              disabled: isPosting || !projectComment.trim(),
              className: "bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-6 py-2 rounded-lg transition-colors",
              children: isPosting ? "Posting..." : "Post Project"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 882,
              columnNumber: 33
            },
            this
          ),
          /* @__PURE__ */ jsxDEV(
            "button",
            {
              onClick: () => setShowAddProject(false),
              className: "bg-gray-600 hover:bg-gray-700 text-white px-6 py-2 rounded-lg transition-colors",
              children: "Cancel"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 889,
              columnNumber: 33
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 881,
          columnNumber: 29
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 840,
        columnNumber: 25
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 837,
      columnNumber: 21
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "max-h-[70vh] overflow-y-auto", children: loading ? /* @__PURE__ */ jsxDEV("div", { className: "text-center py-12 text-white/80", children: "Loading projects..." }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 902,
      columnNumber: 25
    }, this) : comments.length === 0 ? /* @__PURE__ */ jsxDEV("div", { className: "text-center py-12 text-white/80", children: "No projects shared yet. Be the first to add one! \u{1F680}" }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 906,
      columnNumber: 25
    }, this) : /* @__PURE__ */ jsxDEV("div", { className: "project-grid", children: comments.map((comment) => /* @__PURE__ */ jsxDEV(ProjectCommentCard, { comment }, comment.id, false, {
      fileName: "<stdin>",
      lineNumber: 912,
      columnNumber: 33
    }, this)) }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 910,
      columnNumber: 25
    }, this) }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 900,
      columnNumber: 17
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 812,
    columnNumber: 13
  }, this) }, void 0, false, {
    fileName: "<stdin>",
    lineNumber: 811,
    columnNumber: 9
  }, this);
}
function ProjectCommentCard({ comment }) {
  const [projectData, setProjectData] = useState({});
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetchProjectData();
  }, []);
  const fetchProjectData = async () => {
    try {
      const projectsData = {};
      for (const extracted of comment.extractedProjects) {
        try {
          let apiUrl;
          if (extracted.type === "project") {
            const projectId = extracted.url.match(/\/p\/([a-z0-9_-]{20})/)[1];
            apiUrl = `/api/v1/projects/${projectId}`;
          } else {
            const slugMatch = extracted.url.match(/@([a-zA-Z0-9_]{3,32})\/([a-zA-Z0-9-]{3,50})(?:\/v(\d+))?/);
            if (slugMatch) {
              const [, username, slug, version] = slugMatch;
              apiUrl = `/api/v1/users/${username}/slugs/${slug}`;
            }
          }
          if (apiUrl) {
            const response = await fetch(apiUrl);
            if (response.ok) {
              const data = await response.json();
              const project = data.project || {};
              const stats = project.stats || { views: 0, likes: 0, comments: 0 };
              let finalStats = stats;
              if (data.site && (!stats.views && !stats.likes && !stats.comments)) {
                finalStats = {
                  views: project.stats?.views || 0,
                  likes: project.stats?.likes || 0,
                  comments: project.stats?.comments || 0
                };
              }
              projectsData[extracted.url] = {
                project: {
                  ...project,
                  stats: finalStats
                },
                site: data.site,
                project_revision: data.project_revision
              };
            } else {
              console.warn(`Failed to fetch project data for ${extracted.url}:`, response.status, response.statusText);
            }
          }
        } catch (error) {
          console.error("Error fetching project data for URL:", extracted.url, error);
        }
      }
      setProjectData(projectsData);
    } catch (error) {
      console.error("Error fetching project data:", error);
    } finally {
      setLoading(false);
    }
  };
  if (loading) {
    return /* @__PURE__ */ jsxDEV("div", { className: "project-card-gallery glass-effect rounded-xl p-4 animate-pulse", children: [
      /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 h-40 rounded-lg mb-4" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 998,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 h-4 rounded mb-2" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 999,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 h-3 rounded w-2/3" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1e3,
        columnNumber: 17
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 997,
      columnNumber: 13
    }, this);
  }
  return /* @__PURE__ */ jsxDEV("div", { className: "project-card-gallery glass-effect rounded-xl p-4", children: [
    /* @__PURE__ */ jsxDEV("div", { className: "flex items-center mb-3", children: [
      /* @__PURE__ */ jsxDEV(
        "img",
        {
          src: `https://images.websim.com/avatar/${comment.author.username}`,
          alt: comment.author.username,
          className: "w-8 h-8 rounded-full mr-3"
        },
        void 0,
        false,
        {
          fileName: "<stdin>",
          lineNumber: 1008,
          columnNumber: 17
        },
        this
      ),
      /* @__PURE__ */ jsxDEV("div", { children: [
        /* @__PURE__ */ jsxDEV("div", { className: "text-white font-medium", children: [
          "@",
          comment.author.username
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1014,
          columnNumber: 21
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "text-white/60 text-xs", children: new Date(comment.created_at).toLocaleDateString() }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 1015,
          columnNumber: 21
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1013,
        columnNumber: 17
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1007,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "text-white/90 text-sm mb-4 line-clamp-3", children: comment.raw_content.replace(/https:\/\/websim\.com\/[^\s]+/g, "").trim() }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 1021,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "space-y-3", children: comment.extractedProjects.map((extracted, index) => {
      const data = projectData[extracted.url];
      if (!data) return null;
      const thumbnailUrl = data.project?.thumbnail?.url || (data.site?.id ? `https://images.websim.com/v1/site/${data.site.id}/600` : null);
      const stats = data.project?.stats || {};
      const views = stats.views || 0;
      const likes = stats.likes || 0;
      const comments = stats.comments || 0;
      return /* @__PURE__ */ jsxDEV("div", { className: "border border-white/20 rounded-lg overflow-hidden", children: [
        thumbnailUrl && /* @__PURE__ */ jsxDEV(
          "img",
          {
            src: thumbnailUrl,
            alt: data.project?.title || "Project",
            className: "w-full h-32 object-cover"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 1042,
            columnNumber: 33
          },
          this
        ),
        /* @__PURE__ */ jsxDEV("div", { className: "p-3", children: [
          /* @__PURE__ */ jsxDEV(
            "a",
            {
              href: extracted.url,
              target: "_blank",
              rel: "noopener noreferrer",
              className: "text-blue-300 hover:text-blue-200 font-medium group block",
              children: [
                data.project?.title || "Untitled Project",
                /* @__PURE__ */ jsxDEV("span", { className: "inline-block transition-transform group-hover:translate-x-1 ml-1", children: "\u2192" }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 1056,
                  columnNumber: 37
                }, this)
              ]
            },
            void 0,
            true,
            {
              fileName: "<stdin>",
              lineNumber: 1049,
              columnNumber: 33
            },
            this
          ),
          data.project?.description && /* @__PURE__ */ jsxDEV("p", { className: "text-white/70 text-xs mt-1 line-clamp-2", children: data.project.description }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 1059,
            columnNumber: 37
          }, this),
          /* @__PURE__ */ jsxDEV("div", { className: "flex items-center justify-between mt-2 text-xs text-white/60", children: [
            /* @__PURE__ */ jsxDEV("span", { children: [
              "by @",
              data.project?.created_by?.username
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 1064,
              columnNumber: 37
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "flex items-center gap-3", children: [
              /* @__PURE__ */ jsxDEV("span", { className: "flex items-center gap-1", title: `${views} views`, children: [
                /* @__PURE__ */ jsxDEV("svg", { width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: [
                  /* @__PURE__ */ jsxDEV("path", { d: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 1068,
                    columnNumber: 49
                  }, this),
                  /* @__PURE__ */ jsxDEV("circle", { cx: "12", cy: "12", r: "3", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 1069,
                    columnNumber: 49
                  }, this)
                ] }, void 0, true, {
                  fileName: "<stdin>",
                  lineNumber: 1067,
                  columnNumber: 45
                }, this),
                views.toLocaleString()
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 1066,
                columnNumber: 41
              }, this),
              /* @__PURE__ */ jsxDEV("span", { className: "flex items-center gap-1", title: `${likes} likes`, children: [
                /* @__PURE__ */ jsxDEV("svg", { width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ jsxDEV("path", { d: "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 1075,
                  columnNumber: 49
                }, this) }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 1074,
                  columnNumber: 45
                }, this),
                likes.toLocaleString()
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 1073,
                columnNumber: 41
              }, this),
              /* @__PURE__ */ jsxDEV("span", { className: "flex items-center gap-1", title: `${comments} comments`, children: [
                /* @__PURE__ */ jsxDEV("svg", { width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", xmlns: "http://www.w3.org/2000/svg", children: /* @__PURE__ */ jsxDEV("path", { d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", stroke: "currentColor", strokeWidth: "2" }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 1081,
                  columnNumber: 49
                }, this) }, void 0, false, {
                  fileName: "<stdin>",
                  lineNumber: 1080,
                  columnNumber: 45
                }, this),
                comments.toLocaleString()
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 1079,
                columnNumber: 41
              }, this),
              data.project?.current_version && /* @__PURE__ */ jsxDEV("span", { className: "text-purple-400", title: `Version ${data.project.current_version}`, children: [
                "v",
                data.project.current_version
              ] }, void 0, true, {
                fileName: "<stdin>",
                lineNumber: 1086,
                columnNumber: 45
              }, this)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 1065,
              columnNumber: 37
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1063,
            columnNumber: 33
          }, this),
          data.project?.visibility && data.project.visibility !== "public" && /* @__PURE__ */ jsxDEV("div", { className: "mt-2", children: /* @__PURE__ */ jsxDEV("span", { className: `px-2 py-1 rounded text-xs ${data.project.visibility === "private" ? "bg-red-600/30 text-red-300" : data.project.visibility === "unlisted" ? "bg-yellow-600/30 text-yellow-300" : "bg-gray-600/30 text-gray-300"}`, children: data.project.visibility }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 1094,
            columnNumber: 41
          }, this) }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 1093,
            columnNumber: 37
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1048,
          columnNumber: 29
        }, this)
      ] }, index, true, {
        fileName: "<stdin>",
        lineNumber: 1040,
        columnNumber: 25
      }, this);
    }) }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 1025,
      columnNumber: 13
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 1006,
    columnNumber: 9
  }, this);
}
function AdminPanel({ tippedProjects, leaderboard, isHalted, effectivelyHalted, shouldBeAutoHalted, projectStatus, totalTipsReceived, redistributionOffset }) {
  const [newProjectUrl, setNewProjectUrl] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");
  const [autoHaltSettings, setAutoHaltSettings] = useState({
    enabled: projectStatus.auto_halt_enabled,
    threshold_type: projectStatus.auto_halt_threshold_type,
    threshold_value: projectStatus.auto_halt_threshold_value
  });
  useEffect(() => {
    setAutoHaltSettings({
      enabled: projectStatus.auto_halt_enabled,
      threshold_type: projectStatus.auto_halt_threshold_type,
      threshold_value: projectStatus.auto_halt_threshold_value
    });
  }, [projectStatus]);
  const handleHaltToggle = async () => {
    await room.collection("project_status").upsert({
      id: "main_status",
      ...projectStatus,
      is_halted: !isHalted,
      auto_halt_triggered: false
      // Reset auto-trigger flag when manually toggling
    });
  };
  const handleAutoHaltUpdate = async () => {
    await room.collection("project_status").upsert({
      id: "main_status",
      ...projectStatus,
      auto_halt_enabled: autoHaltSettings.enabled,
      auto_halt_threshold_type: autoHaltSettings.threshold_type,
      auto_halt_threshold_value: autoHaltSettings.threshold_value
    });
  };
  const addTippedProject = async () => {
    if (!newProjectUrl) return;
    setIsVerifying(true);
    setVerificationMessage("");
    try {
      const urlData = extractProjectIdFromUrl(newProjectUrl);
      if (!urlData) {
        alert("Invalid project URL format. Use either /p/project_id or /@username/slug-name");
        setIsVerifying(false);
        return;
      }
      let projectId;
      if (urlData.type === "slug") {
        const slugResponse = await fetch(`/api/v1/users/${urlData.username}/slugs/${urlData.slug}`);
        if (!slugResponse.ok) {
          throw new Error("Could not find project from slug URL");
        }
        const slugData = await slugResponse.json();
        projectId = slugData.project.id;
      } else {
        projectId = urlData.projectId;
      }
      const existingProjects = await room.collection("tipped_projects").filter({ project_id: projectId }).getList();
      if (existingProjects.length === 0) {
        setVerificationMessage("Project not found in DB. Creating new entry...");
        await room.collection("tipped_projects").create({
          project_url: newProjectUrl,
          project_id: projectId,
          verified_amount: 0,
          verification_status: "pending",
          metadata: {
            url_type: urlData.type,
            ...urlData.type === "slug" && {
              username: urlData.username,
              slug: urlData.slug,
              version: urlData.version
            }
          }
        });
      } else {
        setVerificationMessage("Project found in DB. Re-verifying and updating...");
      }
      await verifyProjectTips(urlData);
      setVerificationMessage("Verification complete!");
      setNewProjectUrl("");
    } catch (error) {
      console.error("Failed to add project:", error);
      alert("Failed to add project");
      setVerificationMessage(`Error: ${error.message}`);
    } finally {
      setTimeout(() => {
        setIsVerifying(false);
        setVerificationMessage("");
      }, 3e3);
    }
  };
  const extractProjectIdFromUrl = (url) => {
    const projectMatch = url.match(/\/p\/([a-z0-9_-]{20})/);
    if (projectMatch) {
      return { type: "project", projectId: projectMatch[1] };
    }
    const slugMatch = url.match(/\/@([a-zA-Z0-9_]{3,32})\/([a-zA-Z0-9-]{3,50})(?:\/v(\d+))?/);
    if (slugMatch) {
      return {
        type: "slug",
        username: slugMatch[1],
        slug: slugMatch[2],
        version: slugMatch[3] ? parseInt(slugMatch[3]) : null
      };
    }
    return null;
  };
  const verifyProjectTips = async (urlData) => {
    try {
      const creator = await window.websim.getCreator();
      let projectId;
      if (urlData.type === "slug") {
        const slugResponse = await fetch(`/api/v1/users/${urlData.username}/slugs/${urlData.slug}`);
        if (!slugResponse.ok) {
          throw new Error("Failed to fetch project from slug URL");
        }
        const slugData = await slugResponse.json();
        projectId = slugData.project.id;
      } else {
        projectId = urlData.projectId;
      }
      const projectResponse = await fetch(`/api/v1/projects/${projectId}`);
      const projectData = projectResponse.ok ? await projectResponse.json() : null;
      const response = await fetch(`/api/v1/projects/${projectId}/comments?only_tips=true`);
      const data = await response.json();
      let totalVerifiedTips = 0;
      const creatorTips = [];
      let latestTipTimestamp = null;
      let earliestTipTimestamp = null;
      if (data.comments && data.comments.data) {
        for (const commentData of data.comments.data) {
          const comment = commentData.comment;
          if (comment.author.id === creator.id && comment.card_data?.type === "tip_comment") {
            totalVerifiedTips += comment.card_data.credits_spent;
            creatorTips.push(comment);
            const tipTime = new Date(comment.created_at);
            if (!latestTipTimestamp || tipTime > new Date(latestTipTimestamp)) {
              latestTipTimestamp = comment.created_at;
            }
            if (!earliestTipTimestamp || tipTime < new Date(earliestTipTimestamp)) {
              earliestTipTimestamp = comment.created_at;
            }
          }
        }
      }
      let thumbnailUrl = null;
      if (projectData?.project?.thumbnail?.url) {
        thumbnailUrl = projectData.project.thumbnail.url;
      } else if (projectData?.site?.id) {
        thumbnailUrl = `https://images.websim.com/v1/site/${projectData.site.id}/600`;
      }
      const existingProjects = await room.collection("tipped_projects").filter({
        project_id: projectId
      }).getList();
      if (existingProjects.length > 0) {
        await room.collection("tipped_projects").upsert({
          id: existingProjects[0].id,
          project_url: newProjectUrl || existingProjects[0].project_url,
          // Update URL in case it changed (e.g. slug)
          verified_amount: totalVerifiedTips,
          verification_status: "verified",
          metadata: {
            ...existingProjects[0].metadata,
            // Preserve old metadata
            tip_comments: creatorTips,
            last_verified: (/* @__PURE__ */ new Date()).toISOString(),
            latest_tip_timestamp: latestTipTimestamp,
            earliest_tip_timestamp: earliestTipTimestamp,
            project_title: projectData?.project?.title || "Untitled Project",
            project_thumbnail: thumbnailUrl,
            project_id: projectId,
            url_type: urlData.type,
            ...urlData.type === "slug" && {
              username: urlData.username,
              slug: urlData.slug,
              version: urlData.version
            }
          }
        });
      } else {
        throw new Error(`Could not find project with ID ${projectId} in the database to update.`);
      }
    } catch (error) {
      console.error("Failed to verify tips:", error);
      const searchProjectId = urlData.type === "slug" ? null : urlData.projectId;
      const existingProjects = await room.collection("tipped_projects").filter({
        project_url: newProjectUrl
      }).getList();
      if (existingProjects.length > 0) {
        await room.collection("tipped_projects").upsert({
          id: existingProjects[0].id,
          verification_status: "failed",
          metadata: { error: error.message }
        });
      }
    }
  };
  return /* @__PURE__ */ jsxDEV("div", { className: "space-y-6", children: [
    /* @__PURE__ */ jsxDEV("div", { children: [
      /* @__PURE__ */ jsxDEV("h3", { className: "text-xl font-semibold text-white mb-4", children: "System Control" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1350,
        columnNumber: 18
      }, this),
      shouldBeAutoHalted && !isHalted && /* @__PURE__ */ jsxDEV("div", { className: "bg-yellow-800 border border-yellow-600 text-yellow-100 p-4 rounded-lg mb-4", children: [
        /* @__PURE__ */ jsxDEV("h4", { className: "font-bold text-white", children: "\u26A0\uFE0F Auto-Halt Threshold Reached" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 1355,
          columnNumber: 26
        }, this),
        /* @__PURE__ */ jsxDEV("p", { className: "text-sm", children: "The auto-halt condition has been met. The system should be automatically halted." }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 1356,
          columnNumber: 26
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1354,
        columnNumber: 22
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 p-4 rounded-lg flex items-center justify-between mb-4", children: [
        /* @__PURE__ */ jsxDEV("div", { children: [
          /* @__PURE__ */ jsxDEV("h4", { className: "font-bold text-white", children: "Halt Tipping System" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 1364,
            columnNumber: 26
          }, this),
          /* @__PURE__ */ jsxDEV("p", { className: "text-sm text-white/70", children: [
            "Disable all tipping functionality. A banner will be shown to all users.",
            projectStatus.auto_halt_triggered && /* @__PURE__ */ jsxDEV("span", { className: "block text-yellow-300 mt-1", children: "Currently auto-halted due to threshold being reached." }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 1368,
              columnNumber: 34
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1365,
            columnNumber: 26
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1363,
          columnNumber: 22
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: handleHaltToggle,
            className: `px-6 py-2 rounded-lg font-bold transition-colors ${isHalted ? "bg-yellow-500 hover:bg-yellow-600 text-black" : "bg-red-600 hover:bg-red-700 text-white"}`,
            children: isHalted ? "Resume System" : "Halt System"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 1374,
            columnNumber: 22
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1362,
        columnNumber: 18
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 p-4 rounded-lg", children: [
        /* @__PURE__ */ jsxDEV("h4", { className: "font-bold text-white mb-4", children: "Auto-Halt Thresholds" }, void 0, false, {
          fileName: "<stdin>",
          lineNumber: 1388,
          columnNumber: 22
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "grid md:grid-cols-3 gap-4 mb-4", children: [
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Enable Auto-Halt" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 1391,
              columnNumber: 30
            }, this),
            /* @__PURE__ */ jsxDEV(
              "button",
              {
                onClick: () => setAutoHaltSettings({ ...autoHaltSettings, enabled: !autoHaltSettings.enabled }),
                className: `w-full px-3 py-2 rounded-md font-medium transition-colors ${autoHaltSettings.enabled ? "bg-green-600 hover:bg-green-700 text-white" : "bg-gray-600 hover:bg-gray-700 text-white"}`,
                children: autoHaltSettings.enabled ? "Enabled" : "Disabled"
              },
              void 0,
              false,
              {
                fileName: "<stdin>",
                lineNumber: 1392,
                columnNumber: 30
              },
              this
            )
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1390,
            columnNumber: 26
          }, this),
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Threshold Type" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 1404,
              columnNumber: 30
            }, this),
            /* @__PURE__ */ jsxDEV(
              "select",
              {
                value: autoHaltSettings.threshold_type,
                onChange: (e) => setAutoHaltSettings({ ...autoHaltSettings, threshold_type: e.target.value }),
                className: "w-full bg-white/10 border border-white/20 rounded-md px-3 py-2 text-white",
                disabled: !autoHaltSettings.enabled,
                children: [
                  /* @__PURE__ */ jsxDEV("option", { value: "total_tips", children: "Total Tips Received" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 1411,
                    columnNumber: 34
                  }, this),
                  /* @__PURE__ */ jsxDEV("option", { value: "redistribution_offset", children: "Redistribution Offset" }, void 0, false, {
                    fileName: "<stdin>",
                    lineNumber: 1412,
                    columnNumber: 34
                  }, this)
                ]
              },
              void 0,
              true,
              {
                fileName: "<stdin>",
                lineNumber: 1405,
                columnNumber: 30
              },
              this
            )
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1403,
            columnNumber: 26
          }, this),
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("label", { className: "block text-sm text-white/80 mb-2", children: "Threshold Value" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 1416,
              columnNumber: 30
            }, this),
            /* @__PURE__ */ jsxDEV(
              "input",
              {
                type: "number",
                value: autoHaltSettings.threshold_value,
                onChange: (e) => setAutoHaltSettings({ ...autoHaltSettings, threshold_value: parseInt(e.target.value) || 0 }),
                className: "w-full bg-white/10 border border-white/20 rounded-md px-3 py-2 text-white",
                disabled: !autoHaltSettings.enabled,
                min: "1"
              },
              void 0,
              false,
              {
                fileName: "<stdin>",
                lineNumber: 1417,
                columnNumber: 30
              },
              this
            )
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1415,
            columnNumber: 26
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1389,
          columnNumber: 22
        }, this),
        /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-center", children: [
          /* @__PURE__ */ jsxDEV("div", { className: "text-sm text-white/70", children: [
            "Current values:",
            /* @__PURE__ */ jsxDEV("span", { className: "ml-2 text-white", children: [
              "Total Tips: ",
              totalTipsReceived,
              " | Redistribution Offset: ",
              Math.abs(redistributionOffset)
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 1430,
              columnNumber: 30
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1428,
            columnNumber: 26
          }, this),
          /* @__PURE__ */ jsxDEV(
            "button",
            {
              onClick: handleAutoHaltUpdate,
              className: "bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-md font-medium",
              children: "Update Settings"
            },
            void 0,
            false,
            {
              fileName: "<stdin>",
              lineNumber: 1435,
              columnNumber: 26
            },
            this
          )
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1427,
          columnNumber: 22
        }, this)
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1387,
        columnNumber: 18
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1349,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { children: [
      /* @__PURE__ */ jsxDEV("h3", { className: "text-xl font-semibold text-white mb-4", children: "Add Tipped Project" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1446,
        columnNumber: 17
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "flex gap-4", children: [
        /* @__PURE__ */ jsxDEV(
          "input",
          {
            type: "text",
            value: newProjectUrl,
            onChange: (e) => setNewProjectUrl(e.target.value),
            placeholder: "https://websim.com/p/project_id or https://websim.com/@username/slug-name",
            className: "flex-1 bg-white/10 border border-white/20 rounded-lg px-4 py-2 text-white placeholder-white/50"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 1448,
            columnNumber: 21
          },
          this
        ),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: addTippedProject,
            disabled: isVerifying,
            className: "bg-green-600 text-white px-6 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed",
            children: isVerifying ? "Verifying..." : "Add & Verify"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 1455,
            columnNumber: 21
          },
          this
        )
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1447,
        columnNumber: 17
      }, this),
      verificationMessage && /* @__PURE__ */ jsxDEV("p", { className: "text-white/70 text-sm mt-2", children: verificationMessage }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1464,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1445,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { children: [
      /* @__PURE__ */ jsxDEV("h3", { className: "text-xl font-semibold text-white mb-4", children: "Manage Tipped Projects" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1469,
        columnNumber: 17
      }, this),
      tippedProjects && tippedProjects.length > 0 ? /* @__PURE__ */ jsxDEV("div", { className: "space-y-4", children: tippedProjects.map((project) => /* @__PURE__ */ jsxDEV(
        AdminProjectCard,
        {
          project,
          leaderboard
        },
        project.id,
        false,
        {
          fileName: "<stdin>",
          lineNumber: 1473,
          columnNumber: 28
        },
        this
      )) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1471,
        columnNumber: 21
      }, this) : /* @__PURE__ */ jsxDEV("div", { className: "text-white/60", children: "No tipped projects added yet." }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1481,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1468,
      columnNumber: 13
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 1348,
    columnNumber: 9
  }, this);
}
function AdminProjectCard({ project, leaderboard }) {
  const [isAssigning, setIsAssigning] = useState(false);
  const [optimisticAssignedTippers, setOptimisticAssignedTippers] = useState(project.metadata?.assigned_tippers || []);
  useEffect(() => {
    setOptimisticAssignedTippers(project.metadata?.assigned_tippers || []);
  }, [project.metadata?.assigned_tippers]);
  const handleToggleTipper = async (tipperId) => {
    const isCurrentlyAssigned = optimisticAssignedTippers.includes(tipperId);
    let newAssignedTippers;
    if (isCurrentlyAssigned) {
      newAssignedTippers = optimisticAssignedTippers.filter((id) => id !== tipperId);
    } else {
      newAssignedTippers = [...optimisticAssignedTippers, tipperId];
    }
    setOptimisticAssignedTippers(newAssignedTippers);
    try {
      await room.collection("tipped_projects").upsert({
        id: project.id,
        project_url: project.project_url,
        project_id: project.project_id,
        verified_amount: project.verified_amount,
        verification_status: project.verification_status,
        metadata: {
          ...project.metadata,
          assigned_tippers: newAssignedTippers
        }
      });
    } catch (error) {
      console.error("Failed to update assigned tippers:", error);
      setOptimisticAssignedTippers(optimisticAssignedTippers);
    }
  };
  const assignedAmount = optimisticAssignedTippers.reduce((sum, tipperId) => {
    const tipper = leaderboard?.find((l) => l.id === tipperId);
    return sum + (tipper?.total_amount || 0) / 2;
  }, 0);
  const verifiedAmount = project.verified_amount || 0;
  const difference = verifiedAmount - assignedAmount;
  return /* @__PURE__ */ jsxDEV("div", { className: "bg-white/10 rounded-lg p-4", children: [
    /* @__PURE__ */ jsxDEV("div", { className: "flex justify-between items-start mb-2", children: [
      /* @__PURE__ */ jsxDEV(
        "a",
        {
          href: project.project_url,
          target: "_blank",
          rel: "noopener noreferrer",
          className: "text-blue-300 hover:text-blue-200 truncate max-w-md",
          children: [
            project.metadata?.project_title || project.project_url,
            " ",
            /* @__PURE__ */ jsxDEV("span", { className: "inline-block transition-transform group-hover:translate-x-1", children: "\u2192" }, void 0, false, {
              fileName: "<stdin>",
              lineNumber: 1550,
              columnNumber: 78
            }, this)
          ]
        },
        void 0,
        true,
        {
          fileName: "<stdin>",
          lineNumber: 1544,
          columnNumber: 17
        },
        this
      ),
      /* @__PURE__ */ jsxDEV("span", { className: `px-2 py-1 rounded text-xs ${project.verification_status === "verified" ? "bg-green-600" : project.verification_status === "failed" ? "bg-red-600" : "bg-yellow-600"}`, children: project.verification_status }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1552,
        columnNumber: 17
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1543,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: [
      "Verified Tips: ",
      /* @__PURE__ */ jsxDEV("span", { className: "font-semibold text-green-300", children: [
        verifiedAmount,
        " credits"
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1561,
        columnNumber: 32
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1560,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "text-white/80", children: [
      "Assigned Tips: ",
      /* @__PURE__ */ jsxDEV("span", { className: "font-semibold text-blue-300", children: [
        assignedAmount,
        " credits"
      ] }, void 0, true, {
        fileName: "<stdin>",
        lineNumber: 1564,
        columnNumber: 32
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1563,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: `text-sm ${difference === 0 ? "text-white/60" : difference > 0 ? "text-yellow-400" : "text-red-400"}`, children: difference > 0 ? `Over by ${difference}` : difference < 0 ? `Under by ${Math.abs(difference)}` : "Balanced" }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 1566,
      columnNumber: 13
    }, this),
    /* @__PURE__ */ jsxDEV("div", { className: "mt-4", children: /* @__PURE__ */ jsxDEV(
      "button",
      {
        onClick: () => setIsAssigning(!isAssigning),
        className: "text-sm bg-blue-600/50 hover:bg-blue-600 px-3 py-1 rounded-md",
        children: isAssigning ? "Close" : "Assign Tippers"
      },
      void 0,
      false,
      {
        fileName: "<stdin>",
        lineNumber: 1574,
        columnNumber: 17
      },
      this
    ) }, void 0, false, {
      fileName: "<stdin>",
      lineNumber: 1573,
      columnNumber: 13
    }, this),
    isAssigning && /* @__PURE__ */ jsxDEV("div", { className: "mt-4 p-4 bg-black/20 rounded-lg", children: [
      /* @__PURE__ */ jsxDEV("h4", { className: "font-semibold mb-2", children: "Leaderboard" }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1584,
        columnNumber: 21
      }, this),
      /* @__PURE__ */ jsxDEV("div", { className: "max-h-60 overflow-y-auto space-y-2 pr-2", children: leaderboard && leaderboard.map((tipper) => /* @__PURE__ */ jsxDEV("div", { className: "flex items-center justify-between bg-white/5 p-2 rounded-md", children: [
        /* @__PURE__ */ jsxDEV("div", { className: "flex items-center", children: [
          /* @__PURE__ */ jsxDEV("img", { src: `https://images.websim.com/avatar/${tipper.username}`, className: "w-8 h-8 rounded-full mr-3" }, void 0, false, {
            fileName: "<stdin>",
            lineNumber: 1589,
            columnNumber: 37
          }, this),
          /* @__PURE__ */ jsxDEV("div", { children: [
            /* @__PURE__ */ jsxDEV("div", { className: "font-semibold", children: [
              "@",
              tipper.username
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 1591,
              columnNumber: 41
            }, this),
            /* @__PURE__ */ jsxDEV("div", { className: "text-sm text-white/70", children: [
              tipper.total_amount,
              " credits (Available: ",
              tipper.total_amount / 2,
              ")"
            ] }, void 0, true, {
              fileName: "<stdin>",
              lineNumber: 1592,
              columnNumber: 41
            }, this)
          ] }, void 0, true, {
            fileName: "<stdin>",
            lineNumber: 1590,
            columnNumber: 37
          }, this)
        ] }, void 0, true, {
          fileName: "<stdin>",
          lineNumber: 1588,
          columnNumber: 33
        }, this),
        /* @__PURE__ */ jsxDEV(
          "button",
          {
            onClick: () => handleToggleTipper(tipper.id),
            className: `px-3 py-1 text-xs rounded ${optimisticAssignedTippers.includes(tipper.id) ? "bg-red-500 hover:bg-red-600" : "bg-green-500 hover:bg-green-600"}`,
            children: optimisticAssignedTippers.includes(tipper.id) ? "Remove" : "Add"
          },
          void 0,
          false,
          {
            fileName: "<stdin>",
            lineNumber: 1595,
            columnNumber: 33
          },
          this
        )
      ] }, tipper.id, true, {
        fileName: "<stdin>",
        lineNumber: 1587,
        columnNumber: 29
      }, this)) }, void 0, false, {
        fileName: "<stdin>",
        lineNumber: 1585,
        columnNumber: 21
      }, this)
    ] }, void 0, true, {
      fileName: "<stdin>",
      lineNumber: 1583,
      columnNumber: 17
    }, this)
  ] }, void 0, true, {
    fileName: "<stdin>",
    lineNumber: 1542,
    columnNumber: 10
  }, this);
}
const root = createRoot(document.getElementById("root"));
root.render(/* @__PURE__ */ jsxDEV(App, {}, void 0, false, {
  fileName: "<stdin>",
  lineNumber: 1615,
  columnNumber: 13
}));
